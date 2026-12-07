-- Execute como script no SQL Developer (F5) ou no SQL*Plus.
-- Altere somente o número da solicitação abaixo.
-- Confira o resultado antes de executar COMMIT ou ROLLBACK.
SET SERVEROUTPUT ON SIZE UNLIMITED;

DECLARE
  v_solicitacao CONSTANT NUMBER := 134046;
  v_simular     CONSTANT BOOLEAN := FALSE;
  v_inicio      DATE;
  v_base        MATERIAL.ROTINAFISCALENTRADA%ROWTYPE;
  v_seq_ref     NUMBER;
  v_seq_nova    NUMBER;
  v_ipi         NUMBER;
  v_qtd_ref     NUMBER;
  v_qtd         NUMBER;
  v_cobre       NUMBER;
  v_diferentes  NUMBER;
  v_antes       NUMBER;
  v_depois      NUMBER;
  v_novas       NUMBER := 0;
  v_revisar     NUMBER := 0;
  v_comparacao  VARCHAR2(32767);
  v_sql         VARCHAR2(32767);
BEGIN
  SAVEPOINT antes_rotina_fiscal;

  -- Monta uma comparação de todos os campos copiados, exceto identidade
  -- e vigência. Tipos não previstos impedem a execução automática.
  FOR col IN (
    SELECT column_name, data_type
      FROM all_tab_columns
     WHERE owner = 'MATERIAL'
       AND table_name = 'ROTINAFISCALENTRADA'
       AND column_name NOT IN (
         'COD_GRUPOEMPRESA', 'COD_EMPRESA', 'COD_FILIAL',
         'COD_MATERIAL', 'COD_FORNECEDOR', 'COD_FAMILIA',
         'COD_GRUPOMATERIAL', 'DATAINICIO', 'DATATERMINO', 'SEQUENCIA'
       )
     ORDER BY column_id
  ) LOOP
    IF col.data_type NOT IN ('NUMBER', 'VARCHAR2', 'CHAR', 'DATE') THEN
      RAISE_APPLICATION_ERROR(-20001, 'Tipo de coluna não suportado: ' || col.column_name);
    END IF;
    IF v_comparacao IS NOT NULL THEN v_comparacao := v_comparacao || ' OR '; END IF;
    v_comparacao := v_comparacao || 'DECODE(r."' || col.column_name || '", b."' || col.column_name || '", 1, 0) = 0';
  END LOOP;
  IF v_comparacao IS NULL THEN
    RAISE_APPLICATION_ERROR(-20002, 'Não foi possível ler a estrutura da tabela fiscal.');
  END IF;

  FOR item IN (
    SELECT i.cod_material, m.descricao, c.cod_fornecedor,
           c.cod_grupoempresa, c.cod_empresa, c.cod_filial,
           m.cod_familia, m.cod_grupomaterial,
           TRUNC(MIN(c.datageracao), 'YYYY') inicio,
           COUNT(*) cotacoes,
           SUM(CASE WHEN NVL(i.preco, 0) <= 0 THEN 1 ELSE 0 END) sem_preco
      FROM material.resultadocotacaoitem i
      JOIN material.cotacao c ON c.nr_cotacao = i.nr_cotacao
      JOIN material.solicitacaocompra s ON s.nr_solicitacao = i.nr_solicitacao
      JOIN material.material m ON m.cod_material = i.cod_material
     WHERE i.nr_solicitacao = v_solicitacao
       AND s.situacao = 'P'
       AND c.pendente <> 'C'
       AND i.calculoefetuado = 'F'
       AND NVL(i.situacao, 'N') <> 'C'
     GROUP BY i.cod_material, m.descricao, c.cod_fornecedor,
              c.cod_grupoempresa, c.cod_empresa, c.cod_filial,
              m.cod_familia, m.cod_grupomaterial
     ORDER BY i.cod_material, c.cod_fornecedor
  ) LOOP
    SAVEPOINT antes_item_fiscal;
    BEGIN
    v_inicio := item.inicio;
    -- O IPI 8 foi indicado especificamente para o material 2338
    -- com o fornecedor 1006. Outros casos continuam sem IPI presumido.
    v_ipi := CASE WHEN item.cod_material = 2338 AND item.cod_fornecedor = 1006 THEN 8 ELSE NULL END;
    IF v_inicio IS NULL THEN
      v_revisar := v_revisar + 1;
      DBMS_OUTPUT.PUT_LINE('REVISAR: cotação sem data para material ' || item.cod_material);
      CONTINUE;
    END IF;

    SELECT COUNT(*), COUNT(CASE WHEN r.datainicio <= v_inicio
             AND (r.datatermino IS NULL OR r.datatermino >= TRUNC(SYSDATE))
             AND r.cod_familia = item.cod_familia
             AND r.cod_grupomaterial = item.cod_grupomaterial
             AND r.cod_aplicacao = 2 THEN 1 END)
      INTO v_qtd, v_cobre
      FROM material.rotinafiscalentrada r
     WHERE r.cod_grupoempresa = item.cod_grupoempresa
       AND r.cod_empresa = item.cod_empresa
       AND r.cod_filial = item.cod_filial
       AND r.cod_material = item.cod_material
       AND r.cod_fornecedor = item.cod_fornecedor
       AND (r.datatermino IS NULL OR r.datatermino >= v_inicio);
    IF v_qtd > 0 THEN
      IF v_cobre > 0 THEN
        DBMS_OUTPUT.PUT_LINE('EXISTENTE: material ' || item.cod_material || ', fornecedor ' || item.cod_fornecedor || '. Confirme a aplicação no cálculo.');
      ELSE
        v_revisar := v_revisar + 1;
        DBMS_OUTPUT.PUT_LINE('REVISAR: histórico conflitante para material ' || item.cod_material || ', fornecedor ' || item.cod_fornecedor);
      END IF;
      CONTINUE;
    END IF;

    SELECT COUNT(*), MIN(r.sequencia)
      INTO v_qtd_ref, v_seq_ref
      FROM material.rotinafiscalentrada r
     WHERE r.cod_grupoempresa = item.cod_grupoempresa
       AND r.cod_empresa = item.cod_empresa
       AND r.cod_filial = item.cod_filial
       AND r.cod_material = item.cod_material
       AND r.cod_familia = item.cod_familia
       AND r.cod_grupomaterial = item.cod_grupomaterial
       AND r.cod_aplicacao = 2
       AND r.cod_tributacaoicms = 60
       AND r.aliquota_icms = 0
       AND r.geracreditoicms = 'N'
       AND NVL(r.numerocontrato, 0) = 0
       AND r.numero_operacao IS NULL
       AND r.cod_tipofornecedor IS NULL
       AND r.cod_beneficio IS NULL
       AND (v_ipi IS NULL OR r.cod_tributacaoipi = v_ipi)
       AND r.datainicio <= v_inicio
       AND (r.datatermino IS NULL OR r.datatermino >= TRUNC(SYSDATE));
    IF v_qtd_ref = 0 THEN
      v_revisar := v_revisar + 1;
      DBMS_OUTPUT.PUT_LINE('REVISAR: sem referência compatível com ICMS 60 e alíquota 0 para material ' || item.cod_material || ', fornecedor ' || item.cod_fornecedor);
      CONTINUE;
    END IF;

    v_sql := 'SELECT COUNT(*) FROM material.rotinafiscalentrada r JOIN material.rotinafiscalentrada b ON b.sequencia = :seq '
      || 'WHERE r.cod_grupoempresa = :g AND r.cod_empresa = :e AND r.cod_filial = :f '
      || 'AND r.cod_material = :m AND r.cod_familia = :fam AND r.cod_grupomaterial = :grp '
      || 'AND r.cod_aplicacao = 2 AND r.cod_tributacaoicms = 60 AND r.aliquota_icms = 0 AND r.geracreditoicms = ''N'' '
      || 'AND NVL(r.numerocontrato, 0) = 0 AND r.numero_operacao IS NULL AND r.cod_tipofornecedor IS NULL AND r.cod_beneficio IS NULL '
      || 'AND (:ipi IS NULL OR r.cod_tributacaoipi = :ipi2) '
      || 'AND r.datainicio <= :ini AND (r.datatermino IS NULL OR r.datatermino >= TRUNC(SYSDATE)) '
      || 'AND (' || v_comparacao || ')';
    EXECUTE IMMEDIATE v_sql INTO v_diferentes USING v_seq_ref, item.cod_grupoempresa, item.cod_empresa,
      item.cod_filial, item.cod_material, item.cod_familia, item.cod_grupomaterial, v_ipi, v_ipi, v_inicio;
    IF v_diferentes > 0 THEN
      v_revisar := v_revisar + 1;
      DBMS_OUTPUT.PUT_LINE('REVISAR: referências divergentes para material ' || item.cod_material || ', fornecedor ' || item.cod_fornecedor);
      CONTINUE;
    END IF;

    SELECT * INTO v_base FROM material.rotinafiscalentrada WHERE sequencia = v_seq_ref;
    IF v_base.cod_aplicacao <> 2 OR v_base.cod_tributacaoicms <> 60 OR NVL(v_base.aliquota_icms, -1) <> 0
       OR NVL(v_base.geracreditoicms, '?') <> 'N' OR NVL(v_base.numerocontrato, 0) <> 0
       OR v_base.numero_operacao IS NOT NULL OR v_base.cod_tipofornecedor IS NOT NULL OR v_base.cod_beneficio IS NOT NULL THEN
      v_revisar := v_revisar + 1;
      DBMS_OUTPUT.PUT_LINE('REVISAR: referência não corresponde à configuração escolhida ou possui condição específica: ' || v_seq_ref);
      CONTINUE;
    END IF;

    DBMS_OUTPUT.PUT_LINE('REFERÊNCIA ' || v_seq_ref || ': material ' || item.cod_material || ', fornecedor destino ' || item.cod_fornecedor || ', início ' || TO_CHAR(v_inicio, 'DD/MM/YYYY') || ', ICMS ' || v_base.cod_tributacaoicms || ', alíquota ' || v_base.aliquota_icms || ', IPI ' || v_base.cod_tributacaoipi || ', cotações sem preço ' || item.sem_preco);
    IF v_simular THEN CONTINUE; END IF;
    SELECT COUNT(*) INTO v_antes FROM material.rotinafiscalentrada WHERE cod_material=item.cod_material AND cod_fornecedor=item.cod_fornecedor;
    v_base.cod_fornecedor := item.cod_fornecedor;
    v_base.datainicio := v_inicio;
    v_base.sequencia := 0; -- o gatilho do Oracle gera a sequência
    INSERT INTO material.rotinafiscalentrada VALUES v_base;
    SELECT COUNT(*) INTO v_depois FROM material.rotinafiscalentrada WHERE cod_material=item.cod_material AND cod_fornecedor=item.cod_fornecedor;
    IF v_depois <> v_antes + 1 THEN RAISE_APPLICATION_ERROR(-20003, 'Quantidade de rotinas inesperada; possível replicação.'); END IF;
    SELECT COUNT(*) INTO v_qtd FROM material.rotinafiscalentrada r
     WHERE r.cod_grupoempresa=item.cod_grupoempresa AND r.cod_empresa=item.cod_empresa AND r.cod_filial=item.cod_filial
       AND r.cod_material=item.cod_material AND r.cod_fornecedor=item.cod_fornecedor
       AND r.cod_familia=item.cod_familia AND r.cod_grupomaterial=item.cod_grupomaterial
       AND r.datainicio=v_inicio AND r.cod_aplicacao=2 AND r.cod_tributacaoicms=60
       AND r.aliquota_icms=0 AND r.geracreditoicms='N';
    IF v_qtd <> 1 THEN RAISE_APPLICATION_ERROR(-20004, 'Conferência da rotina inserida falhou.'); END IF;
    SELECT r.sequencia INTO v_seq_nova FROM material.rotinafiscalentrada r
     WHERE r.cod_grupoempresa=item.cod_grupoempresa AND r.cod_empresa=item.cod_empresa AND r.cod_filial=item.cod_filial
       AND r.cod_material=item.cod_material AND r.cod_fornecedor=item.cod_fornecedor
       AND r.cod_familia=item.cod_familia AND r.cod_grupomaterial=item.cod_grupomaterial
       AND r.datainicio=v_inicio AND r.cod_aplicacao=2 AND r.cod_tributacaoicms=60
       AND r.aliquota_icms=0 AND r.geracreditoicms='N';
    v_sql := 'SELECT COUNT(*) FROM material.rotinafiscalentrada r JOIN material.rotinafiscalentrada b ON b.sequencia = :ref WHERE r.sequencia = :nova AND (' || v_comparacao || ')';
    EXECUTE IMMEDIATE v_sql INTO v_diferentes USING v_seq_ref, v_seq_nova;
    IF v_diferentes > 0 THEN RAISE_APPLICATION_ERROR(-20005, 'Campos da rotina inserida divergem da referência.'); END IF;
    DBMS_OUTPUT.PUT_LINE('PREPARADA: rotina ' || v_seq_nova || ' para o fornecedor ' || item.cod_fornecedor);
    v_novas := v_novas + 1;
    EXCEPTION WHEN OTHERS THEN
      ROLLBACK TO antes_item_fiscal;
      v_revisar := v_revisar + 1;
      DBMS_OUTPUT.PUT_LINE('ERRO no material ' || item.cod_material || ', fornecedor ' || item.cod_fornecedor || ': ' || SQLERRM);
    END;
  END LOOP;

  IF v_simular THEN
    DBMS_OUTPUT.PUT_LINE('SIMULAÇÃO: nenhum dado foi alterado. Casos para revisão: ' || v_revisar);
  ELSE
    DBMS_OUTPUT.PUT_LINE('Rotinas preparadas: ' || v_novas || '. Casos não preparados para revisão: ' || v_revisar || '. Verifique e execute COMMIT para confirmar ou ROLLBACK para desfazer.');
  END IF;
EXCEPTION WHEN OTHERS THEN
  ROLLBACK TO antes_rotina_fiscal;
  RAISE;
END;
/
