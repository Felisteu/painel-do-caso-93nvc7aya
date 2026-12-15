// temp_ler_resumo.js — lê o resumo gravado do Cristiano e confere campo a campo
// SOMENTE LEITURA.
routerAdd('POST', '/backend/v1/temp/ler-resumo', (e) => {
  const chave = String(e.request.header.get('X-Teste-Key') || '')
  if (chave !== 'teste-isolamento-2026') {
    return e.json(401, { ok: false, motivo: 'chave_do_teste_obrigatoria' })
  }
  const b = (e.requestInfo() && e.requestInfo().body) || {}
  const cnj = String(b.cnj || '0000285-98.2022.5.05.0311').trim()

  let rec = null
  try {
    rec = $app.findFirstRecordByData('painel_resumos', 'cnj', cnj)
  } catch (_) {}
  if (!rec) return e.json(200, { ok: true, existe: false })

  const campos = {}
  let tudo = ''
  try {
    const col = $app.findCollectionByNameOrId('painel_resumos')
    const arr = col.fields || []
    for (let i = 0; i < arr.length; i++) {
      const n = String(arr[i].name || '')
      if (!n || n === 'id') continue
      const v = rec.get(n)
      let tam = ''
      if (v === null || v === undefined || v === '') tam = 'VAZIO'
      else if (typeof v === 'string') tam = v.length + ' chars'
      else tam = 'preenchido'
      campos[n] = tam
      if (typeof v === 'string') tudo += ' ' + v
    }
  } catch (_) {}

  return e.json(200, {
    ok: true,
    existe: true,
    id: rec.id,
    versao: String(rec.getString('versao') || ''),
    estado: String(rec.getString('estado') || ''),
    atualizado_por: String(rec.getString('atualizado_por') || ''),
    atualizado_em: String(rec.get('atualizado_em') || ''),
    campos: campos,
    tem_object_object: tudo.indexOf('[object Object]') >= 0,
    tem_a_verificar: tudo.indexOf('A VERIFICAR') >= 0,
    conteudo: {
      fase_caso: String(rec.getString('fase_caso') || ''),
      o_que_aconteceu: String(rec.getString('o_que_aconteceu') || ''),
      em_discussao: String(rec.getString('em_discussao') || ''),
      o_que_pendente: String(rec.getString('o_que_pendente') || ''),
      proxima_providencia: String(rec.getString('proxima_providencia') || ''),
      status_curto: String(rec.getString('status_curto') || ''),
    },
  })
})
