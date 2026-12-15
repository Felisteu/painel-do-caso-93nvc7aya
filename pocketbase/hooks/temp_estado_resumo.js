// temp_estado_resumo.js — MOSTRA o que está gravado hoje no painel_resumos (15/12/2026)
//
// Pergunta do André: "o resumo do Cristiano já está na versão final?"
// Para responder com fato, e não de memória, esta sonda lê o que está GRAVADO
// agora e diz: quais campos vieram preenchidos, o que está vazio, se tem marca
// de "a verificar" e quando foi montado.
//
// SOMENTE LEITURA. Não monta, não grava, não apaga.
routerAdd('POST', '/backend/v1/temp/estado-resumo', (e) => {
  const chave = String(e.request.header.get('X-Teste-Key') || '')
  if (chave !== 'teste-isolamento-2026') {
    return e.json(401, { ok: false, motivo: 'chave_do_teste_obrigatoria' })
  }

  let recs = []
  try {
    recs = $app.findRecordsByFilter('painel_resumos', '', '-updated', 200, 0)
  } catch (err) {
    return e.json(500, { ok: false, erro: String(err).slice(0, 150) })
  }

  const itens = []
  for (let i = 0; i < recs.length; i++) {
    const r = recs[i]
    const campos = {}
    // quais campos existem e o que tem dentro (só tamanho, não o conteúdo inteiro)
    let col = null
    try {
      col = $app.findCollectionByNameOrId('painel_resumos')
    } catch (_) {}
    const nomes = []
    if (col && col.fields) {
      const arr = col.fields
      for (let j = 0; j < arr.length; j++) {
        const n = String(arr[j].name || '')
        if (n && ['id', 'created', 'updated'].indexOf(n) === -1) nomes.push(n)
      }
    }
    for (let j = 0; j < nomes.length; j++) {
      const v = r.get(nomes[j])
      let resumo = ''
      if (v === null || v === undefined || v === '') resumo = 'VAZIO'
      else if (typeof v === 'string') resumo = v.length + ' chars'
      else if (typeof v === 'boolean') resumo = String(v)
      else resumo = 'preenchido'
      campos[nomes[j]] = resumo
    }

    const tudo = JSON.stringify(r)
    itens.push({
      id: r.id,
      cnj: String(r.getString('cnj') || ''),
      campos: campos,
      tem_a_verificar: tudo.indexOf('A VERIFICAR') >= 0 || tudo.indexOf('A verificar') >= 0,
      tem_a_conferir: tudo.indexOf('A CONFERIR') >= 0,
      liberado_marli: r.getBool ? !!r.getBool('liberado_marli') : null,
      sigiloso: r.getBool ? !!r.getBool('sigiloso') : null,
      created: String(r.get('created') || ''),
      updated: String(r.get('updated') || ''),
      // amostra curta dos campos de texto, para eu ver a QUALIDADE sem despejar tudo
      amostra: {
        status_curto: String(r.getString('status_curto') || '').slice(0, 200),
        fase_caso: String(r.getString('fase_caso') || '').slice(0, 120),
        o_que_pendente: String(r.getString('o_que_pendente') || '').slice(0, 300),
        proxima_providencia: String(r.getString('proxima_providencia') || '').slice(0, 300),
        proxima_data: String(r.getString('proxima_data') || ''),
      },
    })
  }

  // também confere se a ficha existe e quantas linhas de tempo há
  let ficha = 0
  let linhaTempo = 0
  try {
    ficha = $app.findRecordsByFilter('painel_ficha', '', '-updated', 500, 0).length
  } catch (_) {}
  try {
    linhaTempo = $app.findRecordsByFilter('painel_linha_tempo', '', '-data', 500, 0).length
  } catch (_) {}

  return e.json(200, {
    ok: true,
    total_resumos: recs.length,
    total_fichas: ficha,
    total_linha_tempo: linhaTempo,
    itens: itens,
  })
})
