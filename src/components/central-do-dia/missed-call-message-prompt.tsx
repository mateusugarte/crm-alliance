'use client'

import { useEffect, useState } from 'react'
import { Check, Loader2, Ban, AlertTriangle, ICON } from '@/lib/icons'

interface Preview {
  texto: string
  links: { app: string; web: string } | null
  aviso: string | null
  elegivel: boolean
  motivo: string | null
}

type Status = 'loading' | 'ready' | 'opened' | 'error' | 'blocked'

/**
 * Bloco exibido logo depois de registrar "não atendeu" ou "caixa postal":
 * prévia e abertura do WhatsApp do corretor com número e texto prontos; ele só aperta enviar.
 * O clique é registrado no servidor sem bloquear a abertura.
 */
export function MissedCallMessagePrompt({ leadId, callId }: { leadId: string; callId?: string | null }) {
  const [status, setStatus] = useState<Status>('loading')
  const [texto, setTexto] = useState('')
  const [links, setLinks] = useState<Preview['links']>(null)
  const [aviso, setAviso] = useState<string | null>(null)
  const [message, setMessage] = useState<string | null>(null)

  useEffect(() => {
    let active = true
    fetch(`/api/leads/${leadId}/missed-call-message`, { cache: 'no-store' })
      .then(async response => {
        const json = await response.json() as Partial<Preview> & { error?: string }
        if (!active) return
        if (!response.ok) { setStatus('error'); setMessage(json.error ?? 'Não foi possível carregar a mensagem'); return }
        setTexto(json.texto ?? '')
        setLinks(json.links ?? null)
        setAviso(json.aviso ?? null)
        if (json.elegivel && json.links) setStatus('ready')
        else { setStatus('blocked'); setMessage(json.motivo ?? 'Envio indisponível') }
      })
      .catch(() => { if (active) { setStatus('error'); setMessage('Não foi possível carregar a mensagem') } })
    return () => { active = false }
  }, [leadId])

  /** Registra o clique sem bloquear a abertura do WhatsApp (o <a href> navega normalmente). */
  function registrar() {
    setStatus('opened')
    fetch(`/api/leads/${leadId}/missed-call-message`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ ligacao_id: callId ?? null }),
      keepalive: true,
    }).catch(() => { /* o registro é best-effort; o WhatsApp já abriu */ })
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

      {aviso && status !== 'loading' && status !== 'blocked' && (
        <p className="flex items-center gap-1.5 text-2xs text-ink-subtle">
          <AlertTriangle size={ICON.xs} className="flex-shrink-0" /> {aviso}
        </p>
      )}

      {(status === 'ready' || status === 'opened') && links && (
        <div className="flex flex-wrap items-center gap-x-3 gap-y-1.5">
          <a
            href={links.app}
            onClick={registrar}
            className="inline-flex items-center gap-2 rounded-lg bg-brand px-3.5 py-2 text-sm font-semibold text-white transition-ui hover:bg-brand-hover focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2"
          >
            Mandar mensagem no WhatsApp
          </a>
          <a
            href={links.web}
            target="_blank"
            rel="noopener noreferrer"
            onClick={status === 'ready' ? registrar : undefined}
            className="text-2xs text-ink-subtle underline-offset-2 hover:text-ink hover:underline"
          >
            Abrir no WhatsApp Web
          </a>
        </div>
      )}

      {status === 'opened' && (
        <p className="flex items-center gap-1.5 text-xs font-medium text-[var(--success-ink)]">
          <Check size={ICON.xs} /> WhatsApp aberto ✓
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
