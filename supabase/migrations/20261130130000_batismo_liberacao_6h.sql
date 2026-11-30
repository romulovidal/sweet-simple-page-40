-- ============================================================
-- Batismo: nova regra de liberação das lições (30/11/2026)
-- Lição concluída libera a próxima no DIA SEGUINTE às 6h
-- (America/Fortaleza), em vez de iniciado_em + (N-1) * intervalo.
-- ============================================================

CREATE OR REPLACE FUNCTION public.batismo_iniciar_tentativa(
  p_inscricao_id uuid,
  p_tipo text,
  p_licao_id uuid DEFAULT NULL,
  p_termos_aceitos boolean DEFAULT false
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  insc record;
  cfg record;
  licao record;
  existente record;
  qtd integer;
  tempo_min integer;
  sorteadas jsonb;
  nova_id uuid;
  prazo timestamptz;
  liberacao timestamptz;
  envio_anterior timestamptz;
  exercicios_ok integer;
  total_licoes integer;
BEGIN
  IF p_termos_aceitos IS DISTINCT FROM true THEN
    RAISE EXCEPTION 'TERMOS_NAO_ACEITOS';
  END IF;

  SELECT * INTO insc FROM public.batismo_inscricoes WHERE id = p_inscricao_id;
  IF insc IS NULL OR insc.user_id <> auth.uid() THEN
    RAISE EXCEPTION 'INSCRICAO_INVALIDA';
  END IF;

  SELECT * INTO cfg FROM public.batismo_configuracoes WHERE id = 1;

  -- Tentativa já enviada para este tipo/lição? Travada.
  IF EXISTS (
    SELECT 1 FROM public.batismo_tentativas
    WHERE inscricao_id = p_inscricao_id AND tipo = p_tipo
      AND licao_id IS NOT DISTINCT FROM p_licao_id AND status = 'enviada'
  ) THEN
    RAISE EXCEPTION 'TENTATIVA_JA_ENVIADA';
  END IF;

  -- Tentativa em andamento? Retoma (ou fecha com nota 0 se o prazo venceu).
  SELECT * INTO existente FROM public.batismo_tentativas
  WHERE inscricao_id = p_inscricao_id AND tipo = p_tipo
    AND licao_id IS NOT DISTINCT FROM p_licao_id AND status = 'em_andamento'
  ORDER BY iniciada_em DESC LIMIT 1;

  IF existente IS NOT NULL THEN
    IF now() <= existente.prazo_em THEN
      RETURN jsonb_build_object(
        'tentativa_id', existente.id,
        'prazo_em', existente.prazo_em,
        'questoes', existente.questoes_sorteadas
      );
    ELSE
      UPDATE public.batismo_tentativas
      SET status = 'enviada', enviada_em = now(), nota = 0, acertos = 0,
          duration_ms = GREATEST(0, (extract(epoch FROM (existente.prazo_em - existente.iniciada_em)) * 1000)::bigint)
      WHERE id = existente.id;
      PERFORM public.batismo_recalcular_status(p_inscricao_id);
      RAISE EXCEPTION 'TEMPO_ESGOTADO';
    END IF;
  END IF;

  IF p_tipo = 'exercicio' THEN
    SELECT * INTO licao FROM public.batismo_licoes WHERE id = p_licao_id AND ativo = true;
    IF licao IS NULL THEN
      RAISE EXCEPTION 'LICAO_INVALIDA';
    END IF;

    -- Ritmo: lição concluída libera a próxima no dia seguinte às 6h (America/Fortaleza)
    IF licao.ordem > 1 THEN
      SELECT t.enviada_em INTO envio_anterior
      FROM public.batismo_tentativas t
      JOIN public.batismo_licoes l ON l.id = t.licao_id
      WHERE t.inscricao_id = p_inscricao_id AND t.tipo = 'exercicio'
        AND t.status = 'enviada' AND l.ordem = licao.ordem - 1
      ORDER BY t.enviada_em DESC LIMIT 1;
      IF envio_anterior IS NULL THEN
        RAISE EXCEPTION 'LICAO_ANTERIOR_PENDENTE';
      END IF;
      liberacao := (((envio_anterior AT TIME ZONE 'America/Fortaleza')::date + 1) + time '06:00') AT TIME ZONE 'America/Fortaleza';
      IF now() < liberacao THEN
        RAISE EXCEPTION 'LICAO_NAO_LIBERADA';
      END IF;
    END IF;

    qtd := cfg.questoes_por_exercicio;
    tempo_min := cfg.tempo_exercicio_min;

    SELECT jsonb_agg(q ORDER BY random()) INTO sorteadas FROM (
      SELECT jsonb_build_object(
        'codigo', codigo,
        'enunciado', enunciado,
        'alternativas', (
          SELECT jsonb_agg(alt ORDER BY random())
          FROM jsonb_array_elements_text(alternativas) AS alt
        )
      ) AS q
      FROM public.batismo_questoes
      WHERE ativo = true AND tipo = 'exercicio' AND licao_id = p_licao_id
      ORDER BY random()
      LIMIT qtd
    ) s;

  ELSIF p_tipo IN ('prova_final', 'recuperacao') THEN
    IF p_tipo = 'recuperacao' THEN
      IF NOT insc.recuperacao_autorizada OR insc.status <> 'reprovado' THEN
        RAISE EXCEPTION 'RECUPERACAO_NAO_AUTORIZADA';
      END IF;
    END IF;

    SELECT count(*) INTO total_licoes FROM public.batismo_licoes WHERE ativo = true;
    SELECT count(*) INTO exercicios_ok FROM public.batismo_tentativas
    WHERE inscricao_id = p_inscricao_id AND tipo = 'exercicio' AND status = 'enviada';
    IF exercicios_ok < total_licoes THEN
      RAISE EXCEPTION 'EXERCICIOS_PENDENTES';
    END IF;

    qtd := cfg.questoes_prova_final;
    tempo_min := cfg.tempo_prova_final_min;

    SELECT jsonb_agg(q ORDER BY random()) INTO sorteadas FROM (
      SELECT jsonb_build_object(
        'codigo', codigo,
        'enunciado', enunciado,
        'alternativas', (
          SELECT jsonb_agg(alt ORDER BY random())
          FROM jsonb_array_elements_text(alternativas) AS alt
        )
      ) AS q
      FROM public.batismo_questoes
      WHERE ativo = true AND tipo = 'prova_final'
      ORDER BY random()
      LIMIT qtd
    ) s;
  ELSE
    RAISE EXCEPTION 'TIPO_INVALIDO';
  END IF;

  IF sorteadas IS NULL OR jsonb_array_length(sorteadas) = 0 THEN
    RAISE EXCEPTION 'SEM_QUESTOES_NO_BANCO';
  END IF;

  prazo := now() + tempo_min * interval '1 minute';

  INSERT INTO public.batismo_tentativas (
    inscricao_id, tipo, licao_id, questoes_sorteadas, prazo_em, total, termos_aceitos_em
  ) VALUES (
    p_inscricao_id, p_tipo, p_licao_id, sorteadas, prazo, jsonb_array_length(sorteadas), now()
  ) RETURNING id INTO nova_id;

  RETURN jsonb_build_object(
    'tentativa_id', nova_id,
    'prazo_em', prazo,
    'questoes', sorteadas
  );
END;
$$;

REVOKE ALL ON FUNCTION public.batismo_iniciar_tentativa(uuid, text, uuid, boolean) FROM public, anon;
GRANT EXECUTE ON FUNCTION public.batismo_iniciar_tentativa(uuid, text, uuid, boolean) TO authenticated, service_role;
