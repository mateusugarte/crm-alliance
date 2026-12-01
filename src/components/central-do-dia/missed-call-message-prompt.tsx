'use client'

import { useEffect, useState } from 'react'
import { Check, Loader2, Ban, AlertTriangle, ICON } from '@/lib/icons'

interface Preview {
  texto: string
  elegivel: boolean
  motivo: string | null
}

type Status = 'loading' | 'ready' | 'sending' | 'sent' | 'error' | 'blocked'

/**
 * Bloco exibido logo depois de registrar "não atendeu" ou "caixa postal":
 * prévia do WhatsApp e envio com 1 clique. A elegibilidade é revalidada no servidor.
 */
export function MissedCallMessagePrompt({ leadId, callId }: { leadId: string; callId?: string | null }) {
  const [status, setStatus] = useState<Status>('loading')
  const [texto, setTexto] = useState('')
  const [message, setMessage] = useState<string | null>(null)

  useEffect(() => {
    let active = true
    fetch(`/api/leads/${leadId}/missed-call-message`, { cache: 'no-store' })
      .then(async response => {
        const json = await response.json() as Partial<Preview> & { error?: string }
        if (!active) return
        if (!response.ok) { setStatus('error'); setMessage(json.error ?? 'Não foi possível carregar a mensagem'); return }
        setTexto(json.texto ?? '')
        if (json.elegivel) setStatus('ready')
        else { setStatus('blocked'); setMessage(json.motivo ?? 'Envio indisponível') }
      })
      .catch(() => { if (active) { setStatus('error'); setMessage('Não foi possível carregar a mensagem') } })
    return () => { active = false }
  }, [leadId])

  async function send() {
    setStatus('sending')
    setMessage(null)
    try {
      const response = await fetch(`/api/leads/${leadId}/missed-call-message`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ ligacao_id: callId ?? null }),
      })
      const json = await response.json() as { error?: string }
      if (response.status === 409) { setStatus('blocked'); setMessage(json.error ?? 'Envio indisponível'); return }
      if (!response.ok) { setStatus('error'); setMessage(json.error ?? 'Falha ao enviar'); return }
      setStatus('sent')
    } catch {
      setStatus('error')
      setMessage('Falha ao enviar. Tente de novo.')
    }
  }

  return (
    <div className="space-y-2 rounded-[var(--radius-card)] bg-surface-sunken p-3.5">
      <p className="text-xs font-medium text-ink">Avisar o lead pelo WhatsApp</p>

      {status === 'loading' && (
        <p className="flex items-center gap-2 text-xs text-ink-subtle">
          <Loader2 size={ICON.xs} className="animate-spin" /> Preparando mensagem…
        </p>
      )}

      {status !== 'loading' && texto && (
        <p className="rounded-lg border border-line-strong px-3 py-2 text-xs leading-relaxed text-ink-muted">{texto}</p>
      )}

      {(status === 'ready' || status === 'sending' || status === 'error') && (
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={send}
            disabled={status === 'sending'}
            className="inline-flex items-center gap-2 rounded-lg bg-brand px-3.5 py-2 text-sm font-semibold text-white transition-ui hover:bg-brand-hover focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 disabled:opacity-60"
          >
            {status === 'sending' && <Loader2 size={ICON.xs} className="animate-spin" />}
            {status === 'sending' ? 'Enviando…' : status === 'error' ? 'Tentar de novo' : 'Enviar WhatsApp'}
          </button>
          <span className="text-2xs text-ink-subtle">Ao enviar, a IA pausa neste lead.</span>
        </div>
      )}

      {status === 'sent' && (
        <p className="flex items-center gap-1.5 text-xs font-medium text-[var(--success-ink)]">
          <Check size={ICON.xs} /> Enviado. A IA está pausada neste lead.
        </p>
      )}
      {status === 'error' && message && (
        <p className="flex items-center gap-1.5 text-xs text-[var(--danger-ink)]">
          <AlertTriangle size={ICON.xs} className="flex-shrink-0" /> {message}
        </p>
      )}
      {status === 'blocked' && message && (
        <p className="flex items-center gap-1.5 text-xs text-ink-subtle">
          <Ban size={ICON.xs} className="flex-shrink-0" /> {message}
        </p>
      )}
    </div>
  )
}
