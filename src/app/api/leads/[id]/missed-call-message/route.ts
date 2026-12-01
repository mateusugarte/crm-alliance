import { NextRequest, NextResponse } from 'next/server'
import { createClient } from '@/lib/supabase/server'
import {
  MISSED_CALL_CONFIG_KEY, checarElegibilidade, montarLinksWhatsApp, parseMissedCallConfig, renderTemplate,
} from '@/lib/missed-call-message'
import type { Database } from '@/lib/supabase/types'

type InteractionInsert = Database['public']['Tables']['interactions']['Insert']
type EnvioInsert = Database['public']['Tables']['mensagens_ligacao_nao_atendida']['Insert']
type Supabase = Awaited<ReturnType<typeof createClient>>

/** Carrega tudo que a prévia e o registro precisam; a elegibilidade é sempre calculada no servidor. */
async function loadContext(supabase: Supabase, leadId: string) {
  const { data: lead } = await supabase
    .from('leads')
    .select('name, phone, stage')
    .eq('id', leadId)
    .single()
  const leadRow = lead as { name: string | null; phone: string | null; stage: string } | null
  if (!leadRow) return null

  const [{ data: cfg }, { data: last }] = await Promise.all([
    supabase.from('configuracoes_sistema').select('valor').eq('chave', MISSED_CALL_CONFIG_KEY).maybeSingle(),
    supabase.from('mensagens_ligacao_nao_atendida').select('enviada_em').eq('lead_id', leadId)
      .order('enviada_em', { ascending: false }).limit(1).maybeSingle(),
  ])

  const config = parseMissedCallConfig((cfg as { valor: unknown } | null)?.valor)
  const texto = renderTemplate(config.template, leadRow.name)
  const elegibilidade = checarElegibilidade({
    config,
    phone: leadRow.phone,
    stage: leadRow.stage,
    lastSentAt: (last as { enviada_em: string } | null)?.enviada_em ?? null,
  })
  const links = montarLinksWhatsApp(leadRow.phone, texto)
  return { leadRow, texto, links, elegibilidade }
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
    links: ctx.links,
    elegivel: ctx.elegibilidade.ok,
    motivo: ctx.elegibilidade.ok ? null : ctx.elegibilidade.motivo,
    aviso: ctx.elegibilidade.ok ? ctx.elegibilidade.aviso : null,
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

  const { data: profile } = await supabase
    .from('user_profiles')
    .select('full_name')
    .eq('id', user.id)
    .single()
  const senderName = (profile as { full_name: string } | null)?.full_name ?? 'Corretor'

  // O corretor envia pelo próprio WhatsApp: aqui só registramos o clique. Não pausa a IA.
  const interaction: InteractionInsert = {
    lead_id: id,
    direction: 'outbound',
    sender_type: 'corretor',
    sender_name: senderName,
    content: ctx.texto,
    wa_message_id: null,
  }
  const envio: EnvioInsert = {
    lead_id: id,
    ligacao_id: ligacaoId,
    enviada_por: user.id,
    wa_message_id: null,
    texto: ctx.texto,
  }
  const [{ error: interactionError }, { error: envioError }] = await Promise.all([
    supabase.from('interactions').insert(interaction as never),
    supabase.from('mensagens_ligacao_nao_atendida').insert(envio as never),
  ])
  if (interactionError) console.error('[missed-call-message] interactions:', interactionError.message)
  if (envioError) console.error('[missed-call-message] registro do envio:', envioError.message)

  return NextResponse.json({
    data: { registered: true },
  })
}
