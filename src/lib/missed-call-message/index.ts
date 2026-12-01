/**
 * Mensagem de WhatsApp enviada com 1 clique quando o lead não atende a ligação.
 * Lógica pura (sem I/O) para ser testada e reutilizada pela rota e pela UI.
 */

export const MISSED_CALL_CONFIG_KEY = 'msg_ligacao_nao_atendida'
export const MISSED_CALL_DEFAULT_TEMPLATE =
  'Fala {primeiro_nome}, te liguei agorinha mas não consegui falar contigo. Tô com uma condição de negociação no La Reserva que vai te agradar.'
export const MISSED_CALL_COOLDOWN_MS = 24 * 60 * 60 * 1000
export const MISSED_CALL_FIRST_HOUR = 8
export const MISSED_CALL_LAST_HOUR = 21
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

export function hourInSaoPaulo(now: Date): number {
  const h = new Intl.DateTimeFormat('en-US', {
    timeZone: MISSED_CALL_TIME_ZONE,
    hour: '2-digit',
    hourCycle: 'h23',
  }).format(now)
  return Number(h)
}

export interface EligibilityInput {
  config: MissedCallConfig | null
  phone: string | null | undefined
  stage: string | null | undefined
  lastSentAt: string | Date | null | undefined
  hasConnectedInstance: boolean
  now?: Date
}

export type Eligibility = { ok: true } | { ok: false; motivo: string }

export function checarElegibilidade(input: EligibilityInput): Eligibility {
  const now = input.now ?? new Date()
  if (!input.config?.ativo) return { ok: false, motivo: 'A mensagem de ligação não atendida está desativada.' }
  if (!input.phone || !input.phone.replace(/\D/g, '')) return { ok: false, motivo: 'O lead não tem telefone cadastrado.' }
  if (input.stage === 'sem_interesse') return { ok: false, motivo: 'O lead está em Sem interesse e pediu para não ser contatado.' }
  if (input.lastSentAt) {
    const last = new Date(input.lastSentAt).getTime()
    if (now.getTime() - last < MISSED_CALL_COOLDOWN_MS) {
      return { ok: false, motivo: 'Já foi enviada uma mensagem de ligação não atendida para este lead nas últimas 24 horas.' }
    }
  }
  const hour = hourInSaoPaulo(now)
  if (hour < MISSED_CALL_FIRST_HOUR || hour >= MISSED_CALL_LAST_HOUR) {
    return { ok: false, motivo: 'Fora do horário permitido para mensagens (8h às 21h, horário de Brasília).' }
  }
  if (!input.hasConnectedInstance) return { ok: false, motivo: 'Nenhuma instância de WhatsApp conectada.' }
  return { ok: true }
}
