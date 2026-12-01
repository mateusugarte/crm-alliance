import { describe, expect, it } from 'vitest'
import {
  checarElegibilidade, parseMissedCallConfig, primeiroNome, renderTemplate,
  MISSED_CALL_DEFAULT_TEMPLATE, type EligibilityInput,
} from './index'

describe('primeiroNome', () => {
  it('pega a primeira palavra', () => expect(primeiroNome('  Maria da Silva ')).toBe('Maria'))
  it('vazio sem nome', () => {
    expect(primeiroNome('')).toBe('')
    expect(primeiroNome(null)).toBe('')
    expect(primeiroNome('   ')).toBe('')
  })
})

describe('renderTemplate', () => {
  it('troca o primeiro nome', () => {
    expect(renderTemplate(MISSED_CALL_DEFAULT_TEMPLATE, 'João Pedro')).toMatch(/^Fala João, te liguei/)
  })
  it('sem nome não deixa espaço nem vírgula sobrando', () => {
    expect(renderTemplate(MISSED_CALL_DEFAULT_TEMPLATE, '')).toMatch(/^Fala, te liguei agorinha/)
    expect(renderTemplate(MISSED_CALL_DEFAULT_TEMPLATE, null)).not.toContain('  ')
  })
  it('sem nome em outras posições', () => {
    expect(renderTemplate('Oi {primeiro_nome}! Tudo bem?', undefined)).toBe('Oi! Tudo bem?')
  })
})

describe('parseMissedCallConfig', () => {
  it('usa padrão quando inválido', () => {
    expect(parseMissedCallConfig(null)).toEqual({ ativo: true, template: MISSED_CALL_DEFAULT_TEMPLATE })
  })
  it('respeita ativo=false e template custom', () => {
    expect(parseMissedCallConfig({ ativo: false, template: 'x' })).toEqual({ ativo: false, template: 'x' })
  })
})

describe('checarElegibilidade', () => {
  const noon = new Date('2026-06-10T15:00:00Z') // 12h em Brasília
  const base: EligibilityInput = {
    config: { ativo: true, template: 'x' }, phone: '5527999999999', stage: 'lead_frio',
    lastSentAt: null, hasConnectedInstance: true, now: noon,
  }
  it('ok no caso feliz', () => expect(checarElegibilidade(base)).toEqual({ ok: true }))
  it('config inativa ou ausente', () => {
    expect(checarElegibilidade({ ...base, config: { ativo: false, template: 'x' } }).ok).toBe(false)
    expect(checarElegibilidade({ ...base, config: null }).ok).toBe(false)
  })
  it('sem telefone', () => expect(checarElegibilidade({ ...base, phone: '' }).ok).toBe(false))
  it('sem_interesse', () => expect(checarElegibilidade({ ...base, stage: 'sem_interesse' }).ok).toBe(false))
  it('envio nas últimas 24h bloqueia; depois libera', () => {
    expect(checarElegibilidade({ ...base, lastSentAt: '2026-06-10T03:00:00Z' }).ok).toBe(false)
    expect(checarElegibilidade({ ...base, lastSentAt: '2026-06-09T14:00:00Z' }).ok).toBe(true)
  })
  it('horário 8h-21h Brasília', () => {
    expect(checarElegibilidade({ ...base, now: new Date('2026-06-10T10:59:00Z') }).ok).toBe(false) // 7:59
    expect(checarElegibilidade({ ...base, now: new Date('2026-06-10T11:00:00Z') }).ok).toBe(true) // 8:00
    expect(checarElegibilidade({ ...base, now: new Date('2026-06-11T00:00:00Z') }).ok).toBe(false) // 21:00
    expect(checarElegibilidade({ ...base, now: new Date('2026-06-10T23:59:00Z') }).ok).toBe(true) // 20:59
  })
  it('sem instância', () => {
    const r = checarElegibilidade({ ...base, hasConnectedInstance: false })
    expect(r.ok).toBe(false)
    if (!r.ok) expect(r.motivo).toMatch(/instância/)
  })
})
