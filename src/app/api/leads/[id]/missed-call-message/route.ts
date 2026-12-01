import { NextRequest, NextResponse } from 'next/server'
import { createClient } from '@/lib/supabase/server'
import { sendTextMessage } from '@/lib/whatsapp/send'
import { toWhatsAppNumber } from '@/lib/format-phone'
import {
  MISSED_CALL_CONFIG_KEY, checarElegibilidade, parseMissedCallConfig, renderTemplate,
} from '@/lib/missed-call-message'
import type { Database } from '@/lib/supabase/types'

type InteractionInsert = Database['public']['Tables']['interactions']['Insert']
type EnvioInsert = Database['public']['Tables']['mensagens_ligacao_nao_atendida']['Insert']
type Supabase = Awaited<ReturnType<typeof createClient>>

/** Carrega tudo que a prévia e o envio precisam; a elegibilidade é sempre calculada no servidor. */
async function loadContext(supabase: Supabase, leadId: string) {
  const { data: lead } = await supabase
    .from('leads')
    .select('name, phone, stage, automation_paused')
    .eq('id', leadId)
    .single()
  const leadRow = lead as { name: string | null; phone: string | null; stage: string; automation_paused: boolean } | null
  if (!leadRow) return null

  const [{ data: cfg }, { data: last }, { data: instance }] = await Promise.all([
    supabase.from('configuracoes_sistema').select('valor').eq('chave', MISSED_CALL_CONFIG_KEY).maybeSingle(),
    supabase.from('mensagens_ligacao_nao_atendida').select('enviada_em').eq('lead_id', leadId)
      .order('enviada_em', { ascending: false }).limit(1).maybeSingle(),
    supabase.from('wa_instances').select('instance_id').eq('status', 'connected')
      .order('connected_at', { ascending: false }).limit(1).maybeSingle(),
  ])

  const config = parseMissedCallConfig((cfg as { valor: unknown } | null)?.valor)
  const instanceId = (instance as { instance_id: string } | null)?.instance_id ?? null
  const texto = renderTemplate(config.template, leadRow.name)
  const elegibilidade = checarElegibilidade({
    config,
    phone: leadRow.phone,
    stage: leadRow.stage,
    lastSentAt: (last as { enviada_em: string } | null)?.enviada_em ?? null,
    hasConnectedInstance: Boolean(instanceId),
  })
  return { leadRow, texto, elegibilidade, instanceId }
}

export async function GET(
  _request: NextRequest,
  { params }: { params: Promise<{ id: string }> },
) {
  const supabase = await createClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })

  const { id } = await params
  const ctx = await loadContext(supabase, id)
  if (!ctx) return NextResponse.json({ error: 'Lead not found' }, { status: 404 })

  return NextResponse.json({
    texto: ctx.texto,
    elegivel: ctx.elegibilidade.ok,
    motivo: ctx.elegibilidade.ok ? null : ctx.elegibilidade.motivo,
  })
}

export async function POST(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> },
) {
  const supabase = await createClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })

  const { id } = await params
  const body = await request.json().catch(() => ({})) as { ligacao_id?: unknown }
  const ligacaoId = typeof body.ligacao_id === 'string' && body.ligacao_id ? body.ligacao_id : null

  const ctx = await loadContext(supabase, id)
  if (!ctx) return NextResponse.json({ error: 'Lead not found' }, { status: 404 })
  if (!ctx.elegibilidade.ok) {
    return NextResponse.json({ error: ctx.elegibilidade.motivo }, { status: 409 })
  }

  const to = toWhatsAppNumber(ctx.leadRow.phone ?? '')
  if (!to) return NextResponse.json({ error: 'Lead phone number is invalid' }, { status: 422 })

  const { data: profile } = await supabase
    .from('user_profiles')
    .select('full_name')
    .eq('id', user.id)
    .single()
  const senderName = (profile as { full_name: string } | null)?.full_name ?? 'Corretor'

  // A resposta do lead deve cair com o corretor, não com a IA SDR: pausa ANTES de enviar,
  // pelo mesmo RPC da rota /pause. Se não conseguir pausar, não envia.
  if (!ctx.leadRow.automation_paused) {
    const { data: pausedNow, error: pauseError } = await supabase
      .rpc('toggle_automation_pause', { lead_uuid: id } as never)
    if (pauseError || pausedNow !== true) {
      console.error('[missed-call-message] pausar IA:', pauseError?.message ?? `retornou ${String(pausedNow)}`)
      return NextResponse.json(
        { error: 'Não consegui pausar a IA neste lead, então a mensagem não foi enviada.' },
        { status: 409 },
      )
    }
  }

  const result = await sendTextMessage(ctx.instanceId!, to, ctx.texto)
  if (!result.success) {
    console.error('[missed-call-message] Falha na UazAPI:', result.error)
    return NextResponse.json(
      { error: 'Falha ao enviar mensagem no WhatsApp', detail: result.error },
      { status: 502 },
    )
  }

  // A mensagem já saiu: a partir daqui, falhas de registro não podem reenviar nada.
  const interaction: InteractionInsert = {
    lead_id: id,
    direction: 'outbound',
    sender_type: 'corretor',
    sender_name: senderName,
    content: ctx.texto,
    wa_message_id: result.wa_message_id ?? null,
  }
  const envio: EnvioInsert = {
    lead_id: id,
    ligacao_id: ligacaoId,
    enviada_por: user.id,
    wa_message_id: result.wa_message_id ?? null,
    texto: ctx.texto,
  }
  const [{ error: interactionError }, { error: envioError }] = await Promise.all([
    supabase.from('interactions').insert(interaction as never),
    supabase.from('mensagens_ligacao_nao_atendida').insert(envio as never),
  ])
  if (interactionError) console.error('[missed-call-message] interactions:', interactionError.message)
  if (envioError) console.error('[missed-call-message] registro do envio:', envioError.message)

  return NextResponse.json({
    data: { sent: true, wa_message_id: result.wa_message_id, automation_paused: true },
  })
}
