-- Mensagem de WhatsApp com 1 clique quando o lead nao atende a ligacao.
-- Configuracao reaproveita configuracoes_sistema (023); envios ficam em tabela propria.

INSERT INTO configuracoes_sistema (chave, valor)
VALUES (
  'msg_ligacao_nao_atendida',
  jsonb_build_object(
    'ativo', true,
    'template', 'Fala {primeiro_nome}, te liguei agorinha mas não consegui falar contigo. Tô com uma condição de negociação no La Reserva que vai te agradar.'
  )
)
ON CONFLICT (chave) DO NOTHING;

CREATE TABLE IF NOT EXISTS mensagens_ligacao_nao_atendida (
  id            uuid        PRIMARY KEY DEFAULT gen_random_uuid(),
  lead_id       uuid        NOT NULL REFERENCES leads(id) ON DELETE CASCADE,
  ligacao_id    uuid        REFERENCES ligacoes(id) ON DELETE SET NULL,
  enviada_por   uuid        NOT NULL REFERENCES user_profiles(id),
  enviada_em    timestamptz NOT NULL DEFAULT now(),
  wa_message_id text,
  texto         text        NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_msg_lig_nao_atendida_lead
  ON mensagens_ligacao_nao_atendida (lead_id, enviada_em DESC);

ALTER TABLE mensagens_ligacao_nao_atendida ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "msg ligacao nao atendida: autenticados leem" ON mensagens_ligacao_nao_atendida;
CREATE POLICY "msg ligacao nao atendida: autenticados leem"
  ON mensagens_ligacao_nao_atendida FOR SELECT TO authenticated USING (true);

DROP POLICY IF EXISTS "msg ligacao nao atendida: insere o proprio envio" ON mensagens_ligacao_nao_atendida;
CREATE POLICY "msg ligacao nao atendida: insere o proprio envio"
  ON mensagens_ligacao_nao_atendida FOR INSERT TO authenticated
  WITH CHECK (enviada_por = auth.uid());
