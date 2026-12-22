/* Bue Planner — dados.
 * Tudo roda no aparelho, com a conta Google da própria pessoa:
 * a planilha fica no Drive dela e as agendas na Google Agenda dela.
 * Ninguém mais (nem o criador do app) tem acesso a esses dados.
 */
const CLIENT_ID = '911455576569-qii6f8u3ls69mdl4fa8jhaohp7rc8nkm.apps.googleusercontent.com';
const ESC_DRIVE = 'https://www.googleapis.com/auth/drive.file';
const ESC_AGENDA = 'https://www.googleapis.com/auth/calendar.app.created';
const ESCOPOS = ['openid', 'email', 'profile', ESC_DRIVE, ESC_AGENDA].join(' ');
const TAG_AGENDA = ' Inserido por Bue Planner';
const NOME_PLANILHA = 'Bue Planner';

class SemRede extends Error {}
class SemLogin extends Error {}

const SHEETS = 'https://sheets.googleapis.com/v4/spreadsheets';
const DRIVE = 'https://www.googleapis.com/drive/v3/files';
const CAL = 'https://www.googleapis.com/calendar/v3';

// Estado da conexão com o Google (token vale 1 hora)
const G = { token: null, exp: 0, planilha: null, abas: null, config: null };

async function g(metodo, url, corpo) {
  if (!G.token || Date.now() > G.exp - 60000) throw new SemLogin('Reconecte-se ao Google.');
  let r;
  try {
    r = await fetch(url, {
      method: metodo,
      headers: Object.assign({ Authorization: 'Bearer ' + G.token }, corpo ? { 'Content-Type': 'application/json' } : {}),
      body: corpo ? JSON.stringify(corpo) : undefined,
    });
  } catch (e) { throw new SemRede('Sem conexão'); }
  if (r.status === 401) { G.token = null; throw new SemLogin('Reconecte-se ao Google.'); }
  if (r.status === 204) return null;
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error((j.error && j.error.message) || ('Erro ' + r.status + ' do Google'));
  return j;
}

// ===================== layout da planilha (igual ao Bue Calendar) =====================
const P2d = n => (n < 10 ? '0' : '') + n;
const ISOd = (y, m, d) => y + '-' + P2d(m) + '-' + P2d(d);
const MESES_L = [
  ['JANEIRO', 6, 2], ['FEVEREIRO', 6, 10], ['MARÇO', 6, 18],
  ['ABRIL', 15, 2], ['MAIO', 15, 10], ['JUNHO', 15, 18],
  ['JULHO', 23, 2], ['AGOSTO', 23, 10], ['SETEMBRO', 23, 18],
  ['OUTUBRO', 32, 2], ['NOVEMBRO', 32, 10], ['DEZEMBRO', 32, 18],
];
const SEMANA_L = ['DOM', 'SEG', 'TER', 'QUA', 'QUI', 'SEX', 'SAB'];
const POS_ORIG = [{ col: 2, primeira: 44, ultimaLinha: 88 }, { col: 10, primeira: 44, ultimaLinha: 88 }, { col: 18, primeira: 44, ultimaLinha: 88 }];
const NOVAS_L = { linhaTitulo: 92, alturaFaixa: 34, linhasDados: 30, cols: [2, 10, 18] };
const COR_MISTA_PADRAO_D = 265;
const LISTAS_INICIAIS = [
  { id: 'viagens', nome: 'Viagens / Férias', h: 170, pos: 0 },
  { id: 'eventos', nome: 'Eventos & Compromissos', h: 218, pos: 1 },
  { id: 'feriados', nome: 'Feriados', h: 24, pos: 2, feriados: true },
];

function hexDoMatiz(h) {
  const s = 0.68, l = 0.44, a = s * Math.min(l, 1 - l);
  const f = n => { const k = (n + h / 30) % 12; return Math.round(255 * (l - a * Math.max(-1, Math.min(k - 3, 9 - k, 1)))).toString(16).padStart(2, '0'); };
  return ('#' + f(0) + f(8) + f(4)).toUpperCase();
}
function corTexto(hex) {
  const n = parseInt(hex.slice(1), 16), r = n >> 16, gg = (n >> 8) & 255, b = n & 255;
  return (0.299 * r + 0.587 * gg + 0.114 * b) > 165 ? '#141A24' : '#FFFFFF';
}
function rgb(hex) {
  const n = parseInt(hex.slice(1), 16);
  return { red: (n >> 16) / 255, green: ((n >> 8) & 255) / 255, blue: (n & 255) / 255 };
}
function posBloco(pos) {
  if (pos < 3) { const o = POS_ORIG[pos]; return { col: o.col, primeira: o.primeira, ultimaLinha: o.ultimaLinha, linhaTitulo: o.primeira - 2 }; }
  const faixa = Math.floor((pos - 3) / 3), linhaTitulo = NOVAS_L.linhaTitulo + faixa * NOVAS_L.alturaFaixa;
  return { col: NOVAS_L.cols[(pos - 3) % 3], linhaTitulo, primeira: linhaTitulo + 2, ultimaLinha: linhaTitulo + 1 + NOVAS_L.linhasDados };
}
function blocos() {
  return G.config.listas.filter(l => !l.del).sort((a, b) => a.pos - b.pos).map(l => Object.assign(
    { cat: l.id, id: l.id, nome: l.nome, h: l.h, hex: hexDoMatiz(l.h), agendaId: l.agendaId || null, feriados: !!l.feriados, pos: l.pos },
    posBloco(l.pos)));
}
const colLetra = n => { let s = ''; while (n > 0) { const r = (n - 1) % 26; s = String.fromCharCode(65 + r) + s; n = Math.floor((n - 1) / 26); } return s; };
const faixaA1 = (ano, b) => `'${ano}'!${colLetra(b.col)}${b.primeira}:${colLetra(b.col + 2)}${b.ultimaLinha}`;

// Datas: a planilha guarda número de série (dias desde 30/12/1899)
const EPOCA = Date.UTC(1899, 11, 30);
const isoDeSerial = n => { const d = new Date(EPOCA + Math.round(n) * 864e5); return ISOd(d.getUTCFullYear(), d.getUTCMonth() + 1, d.getUTCDate()); };
const serialDeIso = s => { const [y, m, d] = s.split('-').map(Number); return (Date.UTC(y, m - 1, d) - EPOCA) / 864e5; };
function lerData(v) {
  if (typeof v === 'number') return isoDeSerial(v);
  if (typeof v === 'string') {
    const p = v.trim().replace(/[^\d\/]/g, '').split('/');
    if (p.length === 3) { let a = Number(p[2]); if (a < 100) a += 2000; if (p[0] && p[1] && a) return ISOd(a, Number(p[1]), Number(p[0])); }
  }
  return '';
}
const normal = s => String(s || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/\s+/g, ' ').trim();
const somaDias = (iso, n) => { const [y, m, d] = iso.split('-').map(Number); const t = new Date(Date.UTC(y, m - 1, d) + n * 864e5); return ISOd(t.getUTCFullYear(), t.getUTCMonth() + 1, t.getUTCDate()); };
const difDias = (a, b) => (serialDeIso(a) - serialDeIso(b));

// ===================== feriados =====================
function pascoaIso(ano) {
  const a = ano % 19, b = Math.floor(ano / 100), c = ano % 100, d = Math.floor(b / 4), e = b % 4, f = Math.floor((b + 8) / 25);
  const gg = Math.floor((b - f + 1) / 3), h = (19 * a + b - d - gg + 15) % 30, i = Math.floor(c / 4), k = c % 4;
  const l = (32 + 2 * e + 2 * i - h - k) % 7, m = Math.floor((a + 11 * h + 22 * l) / 451);
  return ISOd(ano, Math.floor((h + l - 7 * m + 114) / 31), ((h + l - 7 * m + 114) % 31) + 1);
}
function deslocamentoMovel(desc) {
  const n = normal(desc);
  if (n.includes('cinzas')) return -46;
  if (n.includes('carnaval')) return -47;
  if (n.includes('paixao') || /sexta.?feira santa/.test(n)) return -2;
  if (n.includes('corpus christi')) return 60;
  if (n.includes('pascoa')) return 0;
  return null;
}
/** Feriados nacionais do Brasil para um ano novo (sem planilha de origem). */
function feriadosNacionais(ano) {
  const p = pascoaIso(ano);
  return [
    [ISOd(ano, 1, 1), ISOd(ano, 1, 1), 'Confraternização Universal'],
    [somaDias(p, -48), somaDias(p, -47), 'Carnaval (ponto facultativo)'],
    [somaDias(p, -2), somaDias(p, -2), 'Sexta-feira Santa (Paixão de Cristo)'],
    [ISOd(ano, 4, 21), ISOd(ano, 4, 21), 'Tiradentes'],
    [ISOd(ano, 5, 1), ISOd(ano, 5, 1), 'Dia do Trabalho'],
    [somaDias(p, 60), somaDias(p, 60), 'Corpus Christi (ponto facultativo)'],
    [ISOd(ano, 9, 7), ISOd(ano, 9, 7), 'Independência do Brasil'],
    [ISOd(ano, 10, 12), ISOd(ano, 10, 12), 'Nossa Senhora Aparecida'],
    [ISOd(ano, 11, 2), ISOd(ano, 11, 2), 'Finados'],
    [ISOd(ano, 11, 15), ISOd(ano, 11, 15), 'Proclamação da República'],
    [ISOd(ano, 11, 20), ISOd(ano, 11, 20), 'Dia da Consciência Negra'],
    [ISOd(ano, 12, 25), ISOd(ano, 12, 25), 'Natal'],
  ].map(([ini, fim, desc]) => ({ ini, fim, desc }));
}
/** Datas de um item levado de um ano para outro (móveis recalculados pela Páscoa). */
function novasDatasD(it, ehFeriado, origem, destino) {
  const off = ehFeriado ? deslocamentoMovel(it.desc) : null;
  if (off !== null) {
    const bo = somaDias(pascoaIso(origem), off), bd = somaDias(pascoaIso(destino), off);
    return { ini: somaDias(bd, difDias(it.ini, bo)), fim: somaDias(bd, difDias(it.fim, bo)), movel: true };
  }
  const muda = s => { const [y, m, d] = s.split('-').map(Number); const ny = y + destino - origem; const ult = new Date(Date.UTC(ny, m, 0)).getUTCDate(); return ISOd(ny, m, Math.min(d, ult)); };
  return { ini: muda(it.ini), fim: muda(it.fim), movel: false };
}

// ===================== planilha: achar, criar, configuração =====================
async function carregarAbas() {
  const r = await g('GET', `${SHEETS}/${G.planilha}?fields=sheets.properties(sheetId,title)`);
  G.abas = {};
  r.sheets.forEach(s => { G.abas[s.properties.title] = s.properties.sheetId; });
}
async function lerConfig() {
  const r = await g('GET', `${SHEETS}/${G.planilha}/values/${encodeURIComponent("'_config'!A1")}`);
  G.config = JSON.parse((r.values && r.values[0] && r.values[0][0]) || 'null') ||
    { listas: LISTAS_INICIAIS.map(l => Object.assign({ agendaId: null, cal: null }, l)), corMista: COR_MISTA_PADRAO_D };
}
async function gravarConfig() {
  await g('PUT', `${SHEETS}/${G.planilha}/values/${encodeURIComponent("'_config'!A1")}?valueInputOption=RAW`, { values: [[JSON.stringify(G.config)]] });
}

/** Acha a planilha do Bue Planner no Drive da pessoa; se não existir, cria. */
async function prepararPlanilha(idGuardado) {
  if (idGuardado) {
    try { G.planilha = idGuardado; await carregarAbas(); await lerConfig(); return { criada: false }; }
    catch (e) { if (e instanceof SemRede || e instanceof SemLogin) throw e; G.planilha = null; }
  }
  const q = encodeURIComponent("appProperties has { key='buePlanner' and value='1' } and trashed=false");
  const r = await g('GET', `${DRIVE}?q=${q}&fields=files(id,name)&orderBy=createdTime&pageSize=5`);
  if (r.files && r.files.length) {
    G.planilha = r.files[0].id; await carregarAbas(); await lerConfig(); return { criada: false };
  }
  const ano = new Date().getFullYear();
  const tz = (Intl.DateTimeFormat().resolvedOptions().timeZone) || 'America/Sao_Paulo';
  const s = await g('POST', SHEETS, {
    properties: { title: NOME_PLANILHA, locale: 'pt_BR', timeZone: tz },
    sheets: [
      { properties: { title: String(ano), index: 0, gridProperties: { rowCount: 200, columnCount: 26 } } },
      { properties: { title: '_config', index: 1, hidden: true } },
    ],
  });
  G.planilha = s.spreadsheetId;
  await g('PATCH', `${DRIVE}/${G.planilha}`, { appProperties: { buePlanner: '1' } });
  G.config = { listas: LISTAS_INICIAIS.map(l => Object.assign({ agendaId: null, cal: null }, l)), corMista: COR_MISTA_PADRAO_D };
  await gravarConfig();
  await carregarAbas();
  await montarAno(ano, null);
  return { criada: true };
}

// ===================== desenho da aba de um ano =====================
const fmtCel = (o) => ({ userEnteredFormat: o });
const BORDA = c => ({ style: 'SOLID', color: rgb(c || '#000000') });
const SEM_BORDA = { style: 'NONE' };

function reqTituloBloco(sheetId, b) {
  const req = [{
    updateCells: {
      range: { sheetId, startRowIndex: b.linhaTitulo - 1, endRowIndex: b.linhaTitulo, startColumnIndex: b.col - 1, endColumnIndex: b.col },
      rows: [{ values: [{ userEnteredValue: { stringValue: b.nome.toUpperCase() },
        userEnteredFormat: { backgroundColor: rgb(b.hex), textFormat: { bold: true, foregroundColor: rgb(corTexto(b.hex)) } } }] }],
      fields: 'userEnteredValue,userEnteredFormat(backgroundColor,textFormat)',
    },
  }, {
    updateCells: {
      range: { sheetId, startRowIndex: b.linhaTitulo, endRowIndex: b.linhaTitulo + 1, startColumnIndex: b.col - 1, endColumnIndex: b.col + 2 },
      rows: [{ values: ['Início', 'Fim', 'DESCRIÇÃO'].map(t => ({ userEnteredValue: { stringValue: t },
        userEnteredFormat: { backgroundColor: rgb('#EEF1F5'), textFormat: { bold: true } } })) }],
      fields: 'userEnteredValue,userEnteredFormat(backgroundColor,textFormat)',
    },
  }, {
    repeatCell: {
      range: { sheetId, startRowIndex: b.primeira - 1, endRowIndex: b.ultimaLinha, startColumnIndex: b.col - 1, endColumnIndex: b.col + 1 },
      cell: { userEnteredFormat: { numberFormat: { type: 'DATE', pattern: 'd mmm' } } },
      fields: 'userEnteredFormat.numberFormat',
    },
  }];
  return req;
}
function reqLimparBloco(sheetId, b) {
  return [{
    updateCells: {
      range: { sheetId, startRowIndex: b.linhaTitulo - 1, endRowIndex: b.ultimaLinha, startColumnIndex: b.col - 1, endColumnIndex: b.col + 2 },
      fields: 'userEnteredValue,userEnteredFormat,note',
    },
  }];
}

/** Cria (se preciso) e desenha a aba do ano; leva os feriados da origem ou os nacionais. */
async function montarAno(ano, origem) {
  if (G.abas[String(ano)] === undefined) {
    const r = await g('POST', `${SHEETS}/${G.planilha}:batchUpdate`, {
      requests: [{ addSheet: { properties: { title: String(ano), index: Object.keys(G.abas).filter(t => /^\d{4}$/.test(t) && Number(t) < ano).length,
        gridProperties: { rowCount: 200, columnCount: 26 } } } }],
    });
    G.abas[String(ano)] = r.replies[0].addSheet.properties.sheetId;
  }
  const sid = G.abas[String(ano)], req = [];
  req.push({ updateDimensionProperties: { range: { sheetId: sid, dimension: 'COLUMNS', startIndex: 0, endIndex: 1 }, properties: { pixelSize: 16 }, fields: 'pixelSize' } });
  req.push({ updateDimensionProperties: { range: { sheetId: sid, dimension: 'COLUMNS', startIndex: 1, endIndex: 24 }, properties: { pixelSize: 44 }, fields: 'pixelSize' } });
  req.push({ updateCells: { range: { sheetId: sid, startRowIndex: 1, endRowIndex: 2, startColumnIndex: 1, endColumnIndex: 2 },
    rows: [{ values: [{ userEnteredValue: { stringValue: 'BUE PLANNER' }, userEnteredFormat: { textFormat: { bold: true, fontSize: 18, foregroundColor: rgb('#174EA6') } } }] }],
    fields: 'userEnteredValue,userEnteredFormat.textFormat' } });
  req.push({ updateCells: { range: { sheetId: sid, startRowIndex: 3, endRowIndex: 4, startColumnIndex: 11, endColumnIndex: 13 },
    rows: [{ values: [{ userEnteredValue: { stringValue: 'Ano' }, userEnteredFormat: { horizontalAlignment: 'RIGHT' } },
      { userEnteredValue: { numberValue: ano }, userEnteredFormat: { textFormat: { bold: true, fontSize: 14 } } }] }],
    fields: 'userEnteredValue,userEnteredFormat' } });
  MESES_L.forEach(([nome, linha, col]) => {
    req.push({ unmergeCells: { range: { sheetId: sid, startRowIndex: linha - 1, endRowIndex: linha, startColumnIndex: col - 1, endColumnIndex: col + 6 } } });
    req.push({ mergeCells: { mergeType: 'MERGE_ALL', range: { sheetId: sid, startRowIndex: linha - 1, endRowIndex: linha, startColumnIndex: col - 1, endColumnIndex: col + 6 } } });
    req.push({ updateCells: { range: { sheetId: sid, startRowIndex: linha - 1, endRowIndex: linha + 1, startColumnIndex: col - 1, endColumnIndex: col + 6 },
      rows: [
        { values: Array.from({ length: 7 }, (_, i) => i === 0 ? { userEnteredValue: { stringValue: nome },
          userEnteredFormat: { horizontalAlignment: 'CENTER', textFormat: { bold: true }, borders: { top: BORDA(), bottom: BORDA(), left: BORDA(), right: BORDA() } } } : {}) },
        { values: SEMANA_L.map(d => ({ userEnteredValue: { stringValue: d },
          userEnteredFormat: { horizontalAlignment: 'CENTER', textFormat: { bold: true, fontSize: 9 }, borders: { top: BORDA(), bottom: BORDA(), left: BORDA(), right: BORDA() } } })) },
      ],
      fields: 'userEnteredValue,userEnteredFormat(horizontalAlignment,textFormat,borders)' } });
  });
  blocos().forEach(b => req.push(...reqTituloBloco(sid, b)));
  await g('POST', `${SHEETS}/${G.planilha}:batchUpdate`, { requests: req });

  // feriados
  const bf = blocos().find(b => b.feriados);
  if (bf) {
    const lista = origem ? (await lerAnoD(origem)).listas[bf.cat].filter(it => it.ini && it.fim && it.desc)
      .map(it => Object.assign({ desc: it.desc }, novasDatasD(it, true, origem, ano))) : feriadosNacionais(ano);
    if (lista.length) {
      await g('PUT', `${SHEETS}/${G.planilha}/values/${encodeURIComponent(`'${ano}'!${colLetra(bf.col)}${bf.primeira}:${colLetra(bf.col + 2)}${bf.primeira + lista.length - 1}`)}?valueInputOption=RAW`,
        { values: lista.map(it => [serialDeIso(it.ini), serialDeIso(it.fim), it.desc]) });
    }
  }
  await redesenharAno(ano);
}

/** Lê as listas de um ano. */
async function lerAnoD(ano) {
  const bl = blocos();
  const rs = bl.map(b => 'ranges=' + encodeURIComponent(faixaA1(ano, b))).join('&');
  const r = await g('GET', `${SHEETS}/${G.planilha}/values:batchGet?${rs}&valueRenderOption=UNFORMATTED_VALUE&dateTimeRenderOption=SERIAL_NUMBER`);
  const listas = {};
  bl.forEach((b, i) => {
    const vals = (r.valueRanges[i] && r.valueRanges[i].values) || [];
    listas[b.cat] = [];
    vals.forEach((row, j) => {
      const ini = lerData(row[0]), fim = lerData(row[1]), desc = String(row[2] == null ? '' : row[2]).trim();
      if (!ini && !fim && !desc) return;
      listas[b.cat].push({ linha: b.primeira + j, ini, fim, desc });
    });
  });
  return { ano, aba: String(ano), listas };
}

/** Pinta a grade dos 12 meses com cores, 🚫 e notas (como o "Atualizar Calendário"). */
async function redesenharAno(ano, dados) {
  dados = dados || await lerAnoD(ano);
  const sid = G.abas[String(ano)], bl = blocos(), cor = {}, MIX = hexDoMatiz(COR_MISTA_PADRAO_D);
  bl.forEach(b => { cor[b.cat] = b.hex; });
  const porDia = {};
  bl.forEach(b => (dados.listas[b.cat] || []).forEach(it => {
    if (!it.ini || !it.fim || !it.desc || it.fim < it.ini) return;
    for (let d = it.ini; d <= it.fim; d = somaDias(d, 1)) {
      if (Number(d.slice(0, 4)) !== ano) continue;
      const o = porDia[d] || (porDia[d] = { cnt: {}, notas: [] });
      o.cnt[b.cat] = (o.cnt[b.cat] || 0) + 1;
      if (!o.notas.includes(it.desc)) o.notas.push(it.desc);
    }
  }));
  const req = MESES_L.map(([, linha, col], mi) => {
    const first = new Date(Date.UTC(ano, mi, 1)).getUTCDay(), last = new Date(Date.UTC(ano, mi + 1, 0)).getUTCDate();
    const rows = [];
    for (let l = 0; l < 6; l++) {
      const values = [];
      for (let c = 0; c < 7; c++) {
        const dia = l * 7 + c - first + 1;
        if (dia < 1 || dia > last) {
          values.push({ userEnteredValue: { stringValue: '' }, note: '', userEnteredFormat: { backgroundColor: rgb('#FFFFFF'),
            borders: { top: SEM_BORDA, bottom: SEM_BORDA, left: SEM_BORDA, right: SEM_BORDA } } });
          continue;
        }
        const o = porDia[ISOd(ano, mi + 1, dia)], ks = o ? Object.keys(o.cnt) : [];
        let fundo = (c === 0 || c === 6) ? '#F4F4F4' : '#FFFFFF', fonte = '#000000', negrito = false;
        if (ks.length > 1) { fundo = MIX; fonte = corTexto(MIX); negrito = true; }
        else if (ks.length === 1) { fundo = cor[ks[0]]; fonte = corTexto(fundo); }
        const bloqueio = ks.some(k => o.cnt[k] > 1);
        values.push({
          userEnteredValue: bloqueio ? { stringValue: dia + '🚫' } : { numberValue: dia },
          note: o ? o.notas.join('\n') : '',
          userEnteredFormat: { backgroundColor: rgb(fundo), horizontalAlignment: 'CENTER', verticalAlignment: 'MIDDLE',
            textFormat: { foregroundColor: rgb(fonte), bold: negrito },
            borders: { top: BORDA(), bottom: BORDA(), left: BORDA(), right: BORDA() } },
        });
      }
      rows.push({ values });
    }
    return { updateCells: { range: { sheetId: sid, startRowIndex: linha + 1, endRowIndex: linha + 7, startColumnIndex: col - 1, endColumnIndex: col + 6 },
      rows, fields: 'userEnteredValue,note,userEnteredFormat(backgroundColor,horizontalAlignment,verticalAlignment,textFormat,borders)' } };
  });
  await g('POST', `${SHEETS}/${G.planilha}:batchUpdate`, { requests: req });
}

const anosD = () => Object.keys(G.abas).filter(t => /^\d{4}$/.test(t)).map(Number).sort();
const blocoDe = cat => { const b = blocos().find(x => x.cat === cat); if (!b) throw new Error('Esta lista não existe mais. Recarregue o app.'); return b; };
async function escreverLinha(ano, b, linha, it) {
  await g('PUT', `${SHEETS}/${G.planilha}/values/${encodeURIComponent(`'${ano}'!${colLetra(b.col)}${linha}:${colLetra(b.col + 2)}${linha}`)}?valueInputOption=RAW`,
    { values: [[it.ini ? serialDeIso(it.ini) : '', it.fim ? serialDeIso(it.fim) : '', it.desc]] });
}
async function limparLinha(ano, b, linha) {
  await g('POST', `${SHEETS}/${G.planilha}/values/${encodeURIComponent(`'${ano}'!${colLetra(b.col)}${linha}:${colLetra(b.col + 2)}${linha}`)}:clear`, {});
}
function linhaLivre(dadosLista, b, ocupadas) {
  const usadas = new Set(dadosLista.map(x => x.linha).concat(ocupadas || []));
  for (let l = b.primeira; l <= b.ultimaLinha; l++) if (!usadas.has(l)) return l;
  return -1;
}
const publicas = () => blocos().map(b => ({ id: b.cat, nome: b.nome, h: b.h, hex: b.hex, feriados: b.feriados }));

// ===================== agendas do Google =====================
const CORES_EVENTO = { 1: '#7986CB', 2: '#33B679', 3: '#8E24AA', 4: '#E67C73', 5: '#F6BF26', 6: '#F4511E', 7: '#039BE5', 8: '#616161', 9: '#3F51B5', 10: '#0B8043', 11: '#D50000' };
function corEventoMaisParecida(hex) {
  const a = rgb(hex); let melhor = '7', dist = 9;
  Object.keys(CORES_EVENTO).forEach(k => { const b = rgb(CORES_EVENTO[k]); const d = (a.red - b.red) ** 2 + (a.green - b.green) ** 2 + (a.blue - b.blue) ** 2; if (d < dist) { dist = d; melhor = k; } });
  return melhor;
}
async function definirCorAgenda(l, hex) {
  try {
    await g('PATCH', `${CAL}/users/me/calendarList/${encodeURIComponent(l.agendaId)}?colorRgbFormat=true`, { backgroundColor: hex.toLowerCase(), foregroundColor: corTexto(hex).toLowerCase() });
    l.corEvento = null;
  } catch (e) {
    if (e instanceof SemRede || e instanceof SemLogin) throw e;
    l.corEvento = corEventoMaisParecida(hex);       // sem permissão para a cor exata: usa a mais parecida nos eventos
  }
}
function situacaoAgendasD() {
  return G.config.listas.map(l => {
    const hex = hexDoMatiz(l.h);
    if (l.del) return { nome: l.cal ? l.cal.nome : l.nome, hex: l.cal ? hexDoMatiz(l.cal.h) : hex, status: 'Será excluída, com todos os eventos', tipo: 'excluir' };
    if (!l.agendaId) return { nome: l.nome, hex, status: 'Será criada nesta cor, com os eventos da lista', tipo: 'criar' };
    const mud = [];
    if (!l.cal || l.cal.nome !== l.nome) mud.push(l.cal ? `renomear de "${l.cal.nome}"` : 'aplicar o nome');
    if (!l.cal || l.cal.h !== l.h) mud.push(l.cal ? `trocar a cor (era ${hexDoMatiz(l.cal.h)})` : 'aplicar a cor');
    return { nome: l.nome, hex, status: mud.length ? 'Pendente: ' + mud.join(' e ') : 'Em dia', tipo: mud.length ? 'mudar' : 'ok' };
  });
}
async function eventosDaAgenda(agendaId, ini, fim) {
  let itens = [], page = '';
  do {
    const r = await g('GET', `${CAL}/calendars/${encodeURIComponent(agendaId)}/events?timeMin=${encodeURIComponent(ini)}&timeMax=${encodeURIComponent(fim)}` +
      `&privateExtendedProperty=${encodeURIComponent('bue=1')}&singleEvents=true&maxResults=2500${page ? '&pageToken=' + page : ''}`);
    itens = itens.concat(r.items || []); page = r.nextPageToken || '';
  } while (page);
  return itens.filter(e => e.start && e.start.date);
}
async function aplicarAgendasD() {
  const rel = [], tz = (Intl.DateTimeFormat().resolvedOptions().timeZone) || 'America/Sao_Paulo';
  for (const l of G.config.listas) {
    if (l.del) {
      if (l.agendaId) {
        try { await g('DELETE', `${CAL}/calendars/${encodeURIComponent(l.agendaId)}`); rel.push(`Agenda "${l.cal ? l.cal.nome : l.nome}" excluída.`); }
        catch (e) { if (e instanceof SemRede || e instanceof SemLogin) throw e; rel.push(`Não foi possível excluir a agenda "${l.nome}" (${e.message}).`); }
      }
      continue;
    }
    const hex = hexDoMatiz(l.h);
    if (!l.agendaId) {
      const c = await g('POST', `${CAL}/calendars`, { summary: l.nome, timeZone: tz, description: 'Lista do Bue Planner' });
      l.agendaId = c.id;
      await definirCorAgenda(l, hex);
      rel.push(`Agenda "${l.nome}" criada.`);
    } else {
      const mud = [];
      if (!l.cal || l.cal.nome !== l.nome) { await g('PATCH', `${CAL}/calendars/${encodeURIComponent(l.agendaId)}`, { summary: l.nome }); mud.push('nome'); }
      if (!l.cal || l.cal.h !== l.h) {
        await definirCorAgenda(l, hex); mud.push('cor');
        if (l.corEvento) {                                  // cor por evento: atualiza os eventos já criados
          const evs = await eventosDaAgenda(l.agendaId, '2000-01-01T00:00:00Z', '2100-01-01T00:00:00Z');
          for (const e of evs) await g('PATCH', `${CAL}/calendars/${encodeURIComponent(l.agendaId)}/events/${e.id}`, { colorId: l.corEvento });
        }
      }
      if (mud.length) rel.push(`Agenda "${l.nome}": ${mud.join(' e ')} atualizados.`);
    }
    l.cal = { nome: l.nome, h: l.h };
  }
  G.config.listas = G.config.listas.filter(l => !l.del);
  await gravarConfig();
  return rel;
}
const idEvento = (titulo, ini, fimMais1) => titulo + '_' + ini + '_' + fimMais1;
async function planoSincronizacaoD(ano) {
  const dados = await lerAnoD(ano), add = [], rem = [], fora = [];
  let ok = 0;
  for (const b of blocos()) {
    const daPlanilha = {};
    (dados.listas[b.cat] || []).forEach(it => {
      if (!it.desc) return;
      if (!it.ini || !it.fim) return fora.push(`${it.desc} (sem data)`);
      if (it.fim < it.ini) return fora.push(`${it.desc} (fim antes do início)`);
      if (Number(it.ini.slice(0, 4)) !== ano) return fora.push(`${it.desc} (início fora de ${ano})`);
      const fimMais1 = somaDias(it.fim, 1);
      daPlanilha[idEvento(it.desc, it.ini, fimMais1)] = { titulo: it.desc, ini: it.ini, fim: fimMais1, bloco: b };
    });
    if (!b.agendaId) { Object.values(daPlanilha).forEach(e => add.push(e)); continue; }
    const naAgenda = {};
    (await eventosDaAgenda(b.agendaId, `${ano - 1}-12-31T00:00:00Z`, `${ano + 1}-01-02T00:00:00Z`))
      .filter(e => Number(e.start.date.slice(0, 4)) === ano)
      .forEach(e => { naAgenda[idEvento(e.summary || '', e.start.date, e.end.date)] = e; });
    Object.keys(naAgenda).forEach(id => { if (!(id in daPlanilha)) rem.push({ bloco: b, ev: naAgenda[id] }); });
    Object.keys(daPlanilha).forEach(id => { if (id in naAgenda) ok++; else add.push(daPlanilha[id]); });
  }
  return { ano, add, rem, ok, fora, erros: [] };
}

// ===================== API usada pela tela (mesmos nomes do Bue Calendar) =====================
const DADOS = {
  async apiInicio() {
    await carregarAbas(); await lerConfig();
    return { anos: anosD(), anoAtual: new Date().getFullYear(), listas: publicas(), corMistaPadrao: COR_MISTA_PADRAO_D, corMista: G.config.corMista };
  },
  async apiDadosAno(_t, ano) {
    if (ano === undefined) ano = _t;
    ano = Number(ano);
    if (G.abas[String(ano)] === undefined) throw new Error(`Não existe aba para ${ano}.`);
    return lerAnoD(ano);
  },
  async apiEnviarFila(_t, ops) {
    const res = [], afetados = new Set(), cache = {};
    const mesmo = (x, y) => !!x && !!y && normal(x.desc) === normal(y.desc) && x.ini === y.ini && x.fim === y.fim;
    for (let i = 0; i < (ops || []).length; i++) {
      const op = ops[i];
      try {
        if (op.tipo === 'pref') { G.config.corMista = op.h; await gravarConfig(); res.push({ i, status: 'ok' }); continue; }
        const ano = Number(op.ano);
        if (G.abas[String(ano)] === undefined) throw new Error(`Não existe aba para ${ano}.`);
        const b = blocoDe(op.cat);
        if (!cache[ano]) cache[ano] = await lerAnoD(ano);
        const lista = cache[ano].listas[b.cat] || (cache[ano].listas[b.cat] = []);
        const naLinha = op.linha ? lista.find(x => x.linha === op.linha) : null;
        let alvo = null;
        if (op.base) {
          if (op.forcar && op.linha) alvo = op.linha;
          else if (mesmo(naLinha, op.base)) alvo = op.linha;
          else { const x = lista.find(y => mesmo(y, op.base)); alvo = x ? x.linha : null; }
          if (!alvo && !op.forcar) {
            const atual = (naLinha && normal(naLinha.desc) === normal(op.base.desc)) ? naLinha : lista.find(y => normal(y.desc) === normal(op.base.desc));
            res.push({ i, status: 'conflito', atual: atual ? { ini: atual.ini, fim: atual.fim, desc: atual.desc } : null, linhaAtual: atual ? atual.linha : null });
            continue;
          }
        }
        if (op.tipo === 'excluir') {
          if (alvo) { await limparLinha(ano, b, alvo); cache[ano].listas[b.cat] = lista.filter(x => x.linha !== alvo); }
        } else {
          const n = op.novo || {};
          let ini = n.ini || '', fim = n.fim || '';
          const desc = String(n.desc || '').trim();
          if (!desc) throw new Error('Evento sem descrição.');
          if (ini && !fim) fim = ini;
          if (fim && !ini) ini = fim;
          if (ini && fim && fim < ini) throw new Error(`"${desc}": o fim é anterior ao início.`);
          if (!alvo) { alvo = linhaLivre(lista, b); if (alvo < 0) throw new Error(`Não há linhas livres em ${b.nome}.`); }
          await escreverLinha(ano, b, alvo, { ini, fim, desc });
          const novo = { linha: alvo, ini, fim, desc };
          cache[ano].listas[b.cat] = lista.filter(x => x.linha !== alvo).concat([novo]).sort((x, y) => x.linha - y.linha);
        }
        afetados.add(ano);
        res.push({ i, status: 'ok' });
      } catch (e) {
        if (e instanceof SemRede || e instanceof SemLogin) throw e;
        res.push({ i, status: 'erro', erro: e.message });
      }
    }
    const dados = {};
    for (const a of afetados) { dados[a] = cache[a]; await redesenharAno(a, cache[a]); }
    return { res, dados };
  },
  async apiCopiarParaProximo(_t, ano, itens) {
    ano = Number(ano);
    let criada = false;
    if (G.abas[String(ano + 1)] === undefined) { await montarAno(ano + 1, ano); criada = true; }
    const origem = await lerAnoD(ano), destino = await lerAnoD(ano + 1);
    const existentes = new Set(); Object.values(destino.listas).forEach(l => l.forEach(x => existentes.add(normal(x.desc))));
    const copiados = [], jaExistiam = [], semEspaco = [], vazios = [], ocupadas = {};
    for (const it of itens) {
      const b = blocoDe(it.cat), src = (origem.listas[b.cat] || []).find(x => x.linha === it.linha);
      if (!src || normal(src.desc) !== normal(it.desc)) throw new Error('Um evento mudou de lugar na planilha. Recarregue e tente de novo.');
      if (existentes.has(normal(src.desc))) { jaExistiam.push(`${src.desc} (${b.nome})`); continue; }
      const linha = linhaLivre(destino.listas[b.cat] || [], b, ocupadas[b.cat]);
      if (linha < 0) { semEspaco.push(`${src.desc} (${b.nome})`); continue; }
      const nd = (it.comDatas && src.ini) ? novasDatasD(src, b.feriados, ano, ano + 1) : { ini: '', fim: '' };
      await escreverLinha(ano + 1, b, linha, { ini: nd.ini, fim: nd.fim, desc: src.desc });
      (ocupadas[b.cat] = ocupadas[b.cat] || []).push(linha);
      existentes.add(normal(src.desc));
      copiados.push(`${src.desc} (${b.nome}): ${nd.ini ? fmtD(nd.ini) + (nd.fim !== nd.ini ? ' a ' + fmtD(nd.fim) : '') : 'sem data, a definir'}`);
    }
    await redesenharAno(ano + 1);
    return { destino: ano + 1, criada, copiados, jaExistiam, semEspaco, vazios };
  },
  async apiTransferirFeriados(_t, ano) {
    ano = Number(ano);
    const bf = blocos().find(b => b.feriados);
    if (!bf) throw new Error('Não há lista de feriados.');
    if (G.abas[String(ano + 1)] === undefined) {
      await montarAno(ano + 1, ano);
      const n = ((await lerAnoD(ano + 1)).listas[bf.cat] || []).length;
      return { destino: ano + 1, criada: true, copiados: [`${n} feriado(s)`], ignorados: [], invalidos: [], semEspaco: [] };
    }
    const origem = await lerAnoD(ano), destino = await lerAnoD(ano + 1);
    const ja = new Set((destino.listas[bf.cat] || []).map(x => normal(x.desc)));
    const copiados = [], ignorados = [], invalidos = [], semEspaco = [], ocup = [];
    for (const it of origem.listas[bf.cat] || []) {
      if (!it.ini || !it.fim || !it.desc || it.fim < it.ini) { invalidos.push(it.desc || `linha ${it.linha}`); continue; }
      if (ja.has(normal(it.desc))) { ignorados.push(it.desc); continue; }
      const linha = linhaLivre(destino.listas[bf.cat] || [], bf, ocup);
      if (linha < 0) { semEspaco.push(it.desc); continue; }
      const nd = novasDatasD(it, true, ano, ano + 1);
      await escreverLinha(ano + 1, bf, linha, { ini: nd.ini, fim: nd.fim, desc: it.desc });
      ocup.push(linha);
      copiados.push(`${it.desc}: ${fmtD(nd.ini)}${nd.fim !== nd.ini ? ' a ' + fmtD(nd.fim) : ''}${nd.movel ? ' (data recalculada)' : ''}`);
    }
    await redesenharAno(ano + 1);
    return { destino: ano + 1, criada: false, copiados, ignorados, invalidos, semEspaco };
  },
  async apiCriarProximo(_t, ano) {
    ano = Number(ano);
    if (G.abas[String(ano + 1)] !== undefined) throw new Error(`Já existe uma aba para ${ano + 1}.`);
    await montarAno(ano + 1, ano);
    return { ano: ano + 1, aba: String(ano + 1) };
  },
  async apiSalvarLista(_t, id, nome, h) {
    nome = String(nome || '').trim(); h = Math.max(0, Math.min(359, Math.round(Number(h) || 0)));
    if (!nome) throw new Error('Dê um nome para a lista.');
    const L = G.config.listas;
    if (L.some(l => !l.del && l.id !== id && normal(l.nome) === normal(nome))) throw new Error(`Já existe uma lista chamada "${nome}".`);
    if (id) { const l = L.find(x => x.id === id && !x.del); if (!l) throw new Error('Esta lista não existe mais.'); l.nome = nome; l.h = h; }
    else { const usadas = new Set(L.map(l => l.pos)); let pos = 0; while (usadas.has(pos)) pos++; L.push({ id: 'L' + Date.now().toString(36), nome, h, pos, agendaId: null, cal: null }); }
    await gravarConfig();
    for (const a of anosD()) {
      await g('POST', `${SHEETS}/${G.planilha}:batchUpdate`, { requests: [].concat(...blocos().map(b => reqTituloBloco(G.abas[String(a)], b))) });
      await redesenharAno(a);
    }
    return publicas();
  },
  async apiExcluirLista(_t, id) {
    const l = G.config.listas.find(x => x.id === id && !x.del);
    if (!l) throw new Error('Esta lista não existe mais.');
    const b = blocoDe(id);
    for (const a of anosD()) await g('POST', `${SHEETS}/${G.planilha}:batchUpdate`, { requests: reqLimparBloco(G.abas[String(a)], b) });
    if (l.agendaId) l.del = true; else G.config.listas = G.config.listas.filter(x => x !== l);
    await gravarConfig();
    for (const a of anosD()) await redesenharAno(a);
    return publicas();
  },
  async apiPreviaAgenda() {
    const atual = new Date().getFullYear(), anos = [];
    for (const a of anosD().filter(x => x >= atual)) {
      const p = await planoSincronizacaoD(a);
      anos.push({ ano: a, add: p.add.map(x => ({ titulo: x.titulo, ini: x.ini, fim: somaDias(x.fim, -1), cat: x.bloco.nome })),
        rem: p.rem.map(x => ({ titulo: x.ev.summary, ini: x.ev.start.date, cat: x.bloco.nome })), ok: p.ok, fora: p.fora, erros: p.erros });
    }
    return { agendas: situacaoAgendasD(), anos };
  },
  async apiAplicarAgendas() { return aplicarAgendasD(); },
  async apiSincronizar(_t, ano) {
    ano = Number(ano);
    const agendas = await aplicarAgendasD();
    const p = await planoSincronizacaoD(ano);
    for (const r of p.rem) await g('DELETE', `${CAL}/calendars/${encodeURIComponent(r.bloco.agendaId)}/events/${r.ev.id}`);
    const cfg = {}; G.config.listas.forEach(l => { cfg[l.id] = l; });
    for (const a of p.add) {
      const l = cfg[a.bloco.cat];
      await g('POST', `${CAL}/calendars/${encodeURIComponent(l.agendaId)}/events`, Object.assign({
        summary: a.titulo, description: TAG_AGENDA, start: { date: a.ini }, end: { date: a.fim },
        transparency: 'transparent', extendedProperties: { private: { bue: '1' } },
      }, l.corEvento ? { colorId: l.corEvento } : {}));
    }
    return { ano, adicionados: p.add.length, removidos: p.rem.length, fora: p.fora, agendas };
  },
};
const fmtD = iso => iso.slice(8, 10) + '/' + iso.slice(5, 7) + '/' + iso.slice(0, 4);
