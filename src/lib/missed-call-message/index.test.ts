import { describe, expect, it } from 'vitest'
import {
  checarElegibilidade, montarLinksWhatsApp, parseMissedCallConfig, primeiroNome, renderTemplate,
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

describe('montarLinksWhatsApp', () => {
  it('número com máscara', () => {
    const l = montarLinksWhatsApp('(27) 99999-8888', 'Oi')
    expect(l).toEqual({
      app: 'whatsapp://send?phone=5527999998888&text=Oi',
      web: 'https://wa.me/5527999998888?text=Oi',
    })
  })
  it('número já com 55', () => {
    expect(montarLinksWhatsApp('+55 27 99999-8888', 'x')?.web).toBe('https://wa.me/5527999998888?text=x')
    expect(montarLinksWhatsApp('5527999998888@s.whatsapp.net', 'x')?.app).toContain('phone=5527999998888&')
  })
  it('acentos e emoji', () => {
    const l = montarLinksWhatsApp('27999998888', 'Olá, tudo bem? 😀 & você')
    expect(l?.app).toContain('text=' + encodeURIComponent('Olá, tudo bem? 😀 & você'))
    expect(l?.app).not.toMatch(/text=.*[ &?😀]/)
  })
  it('telefone inválido', () => {
    expect(montarLinksWhatsApp('123', 'x')).toBeNull()
    expect(montarLinksWhatsApp('', 'x')).toBeNull()
    expect(montarLinksWhatsApp(null, 'x')).toBeNull()
  })
})

describe('checarElegibilidade', () => {
  const noon = new Date('2026-06-10T15:00:00Z') // 12h em Brasília
  const base: EligibilityInput = {
    config: { ativo: true, template: 'x' }, phone: '5527999999999', stage: 'lead_frio',
    lastSentAt: null, now: noon,
  }
  it('ok no caso feliz, sem aviso', () => expect(checarElegibilidade(base)).toEqual({ ok: true, aviso: null }))
  it('config inativa ou ausente', () => {
    expect(checarElegibilidade({ ...base, config: { ativo: false, template: 'x' } }).ok).toBe(false)
    expect(checarElegibilidade({ ...base, config: null }).ok).toBe(false)
  })
  it('telefone ausente ou inválido', () => {
    expect(checarElegibilidade({ ...base, phone: '' }).ok).toBe(false)
    expect(checarElegibilidade({ ...base, phone: '123' }).ok).toBe(false)
  })
  it('sem_interesse', () => expect(checarElegibilidade({ ...base, stage: 'sem_interesse' }).ok).toBe(false))
  it('envio nas últimas 24h só avisa; depois sem aviso', () => {
    const r = checarElegibilidade({ ...base, lastSentAt: '2026-06-10T17:32:00Z', now: new Date('2026-06-10T20:00:00Z') })
    expect(r).toEqual({ ok: true, aviso: 'Você já mandou essa mensagem hoje às 14:32.' })
    expect(checarElegibilidade({ ...base, lastSentAt: '2026-06-09T14:00:00Z' })).toEqual({ ok: true, aviso: null })
  })
  it('não trava por horário', () => {
    expect(checarElegibilidade({ ...base, now: new Date('2026-06-10T05:00:00Z') }).ok).toBe(true)
  })
})
