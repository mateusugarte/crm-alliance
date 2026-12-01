import { toWhatsAppNumber } from '@/lib/format-phone'

/**
 * Mensagem de WhatsApp aberta com 1 clique quando o lead não atende a ligação.
 * Lógica pura (sem I/O) para ser testada e reutilizada pela rota e pela UI.
 */

export const MISSED_CALL_CONFIG_KEY = 'msg_ligacao_nao_atendida'
export const MISSED_CALL_DEFAULT_TEMPLATE =
  'Fala {primeiro_nome}, te liguei agorinha mas não consegui falar contigo. Tô com uma condição de negociação no La Reserva que vai te agradar.'
export const MISSED_CALL_NOTICE_WINDOW_MS = 24 * 60 * 60 * 1000
export const MISSED_CALL_TIME_ZONE = 'America/Sao_Paulo'

export interface MissedCallConfig {
  ativo: boolean
  template: string
}

/** Lê o jsonb de configuracoes_sistema; valores ausentes/ inválidos caem no padrão. */
export function parseMissedCallConfig(raw: unknown): MissedCallConfig {
  const obj = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>
  const template = typeof obj.template === 'string' && obj.template.trim() ? obj.template : MISSED_CALL_DEFAULT_TEMPLATE
  return { ativo: typeof obj.ativo === 'boolean' ? obj.ativo : true, template }
}

export function primeiroNome(name: string | null | undefined): string {
  return (name ?? '').trim().split(/\s+/)[0] ?? ''
}

export function renderTemplate(template: string, name: string | null | undefined): string {
  const nome = primeiroNome(name)
  const out = nome
    ? template.replace(/\{primeiro_nome\}/g, nome)
    : template
        // "Fala {primeiro_nome}, te" -> "Fala, te" ; "Oi {primeiro_nome}!" -> "Oi!"
        .replace(/\s*\{primeiro_nome\}/g, '')
  return out.replace(/[ \t]{2,}/g, ' ').trim()
}

export interface WhatsAppLinks {
  app: string
  web: string
}

/** Só dígitos, com DDI 55. Devolve null se não parecer um celular/fixo brasileiro. */
export function normalizarTelefoneBR(telefone: string | null | undefined): string | null {
  const digits = toWhatsAppNumber(telefone ?? '')
  const full = digits.length === 10 || digits.length === 11 ? `55${digits}` : digits
  return /^55\d{10,11}$/.test(full) ? full : null
}

export function montarLinksWhatsApp(telefone: string | null | undefined, texto: string): WhatsAppLinks | null {
  const phone = normalizarTelefoneBR(telefone)
  if (!phone) return null
  const text = encodeURIComponent(texto)
  return {
    app: `whatsapp://send?phone=${phone}&text=${text}`,
    web: `https://wa.me/${phone}?text=${text}`,
  }
}

export interface EligibilityInput {
  config: MissedCallConfig | null
  phone: string | null | undefined
  stage: string | null | undefined
  lastSentAt: string | Date | null | undefined
  now?: Date
}

export type Eligibility = { ok: true; aviso: string | null } | { ok: false; motivo: string }

const HORA_FORMAT = new Intl.DateTimeFormat('pt-BR', {
  timeZone: 'America/Sao_Paulo', hour: '2-digit', minute: '2-digit', hourCycle: 'h23',
})

export function checarElegibilidade(input: EligibilityInput): Eligibility {
  const now = input.now ?? new Date()
  if (!input.config?.ativo) return { ok: false, motivo: 'A mensagem de ligação não atendida está desativada.' }
  if (!normalizarTelefoneBR(input.phone)) return { ok: false, motivo: 'O lead não tem um telefone válido cadastrado.' }
  if (input.stage === 'sem_interesse') return { ok: false, motivo: 'O lead está em Sem interesse e pediu para não ser contatado.' }
  let aviso: string | null = null
  if (input.lastSentAt) {
    const last = new Date(input.lastSentAt)
    if (now.getTime() - last.getTime() < MISSED_CALL_NOTICE_WINDOW_MS) {
      aviso = `Você já mandou essa mensagem hoje às ${HORA_FORMAT.format(last)}.`
    }
  }
  return { ok: true, aviso }
}
