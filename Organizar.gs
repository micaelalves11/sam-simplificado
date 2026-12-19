/**
 * Organizar.gs — botão de menu "Organizar > Reorganizar planilha".
 *
 * Reordena as abas (só a ordem das linhas; nenhum dado é alterado ou apagado):
 *   - Alunos Método: congregação A–Z; dentro de cada congregação, os instrumentos com MAIS alunos vêm primeiro
 *                    (empate: ordem alfabética do instrumento); dentro do instrumento, nome A–Z.
 *   - Alunos MSA:    congregação A–Z, depois nome A–Z.
 *   - ID Usuários:   cargo A–Z, depois nome A–Z.
 * As colunas são achadas pelo NOME no cabeçalho (congregacao, instrumento, nome, cargo, id_membro), não pela letra.
 * Um aluno com várias linhas (um método por linha, nome/id em branco nas de baixo, inclusive células mescladas)
 * anda junto, como um bloco. Linhas totalmente vazias no meio são descartadas.
 *
 * Instalação: colar este arquivo no Apps Script da planilha, salvar e recarregar a planilha.
 * (Se o projeto já tiver uma função onOpen, apague a daqui e acrescente a linha do menu dentro da sua.)
 */

const ORG = {
  ABAS: [
    { nome: 'Alunos Método', modo: 'metodo' },
    { nome: 'Alunos MSA', modo: 'msa' },
    { nome: 'ID Usuários', modo: 'usuarios' }
  ]
};

function onOpen() {
  SpreadsheetApp.getUi().createMenu('Organizar').addItem('Reorganizar planilha', 'ORGANIZAR_planilha').addToUi();
}

function orgNorm_(s) {
  return String(s == null ? '' : s).normalize('NFD').replace(/[̀-ͯ]/g, '').toUpperCase().replace(/\s+/g, ' ').trim();
}
function orgChave_(s) { return orgNorm_(s).toLowerCase().replace(/ /g, '_'); }
function orgVazia_(l) { return l.every(function (x) { return x === '' || x == null; }); }

// Compara textos normalizados; vazio vai sempre para o fim.
function orgCmpTxt_(a, b) {
  if (a === b) return 0;
  if (a === '') return 1;
  if (b === '') return -1;
  return a < b ? -1 : 1;
}

// dados = matriz com cabeçalho na linha 0. Devolve { ordem: [índices antigos na nova ordem], blocos: [{ini, n, novoIni}] }.
// Só a lógica (sem tocar na planilha), para poder ser testada.
function orgOrdenar_(dados, modo) {
  const cab = dados[0].map(orgChave_);
  function col(n) { return cab.indexOf(n); }
  const iId = col('id_membro'), iNome = col('nome'), iCong = col('congregacao'), iInst = col('instrumento'), iCargo = col('cargo');
  if (iNome < 0) throw new Error('Falta a coluna "nome".');
  if (modo !== 'usuarios' && iId < 0) throw new Error('Falta a coluna "id_membro".');
  if (modo !== 'usuarios' && iCong < 0) throw new Error('Falta a coluna "congregacao".');
  const txt = function (l, i) { return i < 0 ? '' : orgNorm_(l[i]); };

  // 1) blocos
  const blocos = [];
  let atual = null;
  for (let i = 1; i < dados.length; i++) {
    const l = dados[i];
    if (orgVazia_(l)) { atual = null; continue; }
    let continua = false;
    if (modo !== 'usuarios' && atual) {
      const id = String(l[iId] === undefined ? '' : l[iId]).trim();
      const nome = String(l[iNome] || '').trim();
      continua = !id && (!nome || orgNorm_(nome) === atual.nome);
    }
    if (continua) { atual.linhas.push(i); continue; }
    atual = { ini: i, linhas: [i], nome: txt(l, iNome), cong: txt(l, iCong), inst: txt(l, iInst), cargo: txt(l, iCargo) };
    blocos.push(atual);
  }

  // 2) ordem
  if (modo === 'metodo') {
    const cont = {};                                                  // congregação|instrumento -> quantos alunos
    blocos.forEach(function (b) { const k = b.cong + '|' + b.inst; cont[k] = (cont[k] || 0) + 1; });
    blocos.forEach(function (b) { b.qtd = b.inst ? cont[b.cong + '|' + b.inst] : -1; });
    blocos.sort(function (a, b) {
      return orgCmpTxt_(a.cong, b.cong) || (b.qtd - a.qtd) || orgCmpTxt_(a.inst, b.inst) || orgCmpTxt_(a.nome, b.nome) || (a.ini - b.ini);
    });
  } else if (modo === 'msa') {
    blocos.sort(function (a, b) { return orgCmpTxt_(a.cong, b.cong) || orgCmpTxt_(a.nome, b.nome) || (a.ini - b.ini); });
  } else {
    blocos.sort(function (a, b) { return orgCmpTxt_(a.cargo, b.cargo) || orgCmpTxt_(a.nome, b.nome) || (a.ini - b.ini); });
  }

  const ordem = [];
  blocos.forEach(function (b) { b.novoIni = ordem.length + 1; b.linhas.forEach(function (i) { ordem.push(i); }); });
  return { ordem: ordem, blocos: blocos };
}

// Reordena uma aba. Devolve { alunos (blocos), mudou: bool }.
function orgOrganizarAba_(aba, modo) {
  const nL = aba.getLastRow(), nC = aba.getLastColumn();
  if (nL < 2) return { blocos: 0, mudou: false };
  const rng = aba.getRange(1, 1, nL, nC);
  const valores = rng.getValues(), formulas = rng.getFormulas();
  // valor, ou a fórmula quando a célula tem uma (setValues grava texto iniciado por "=" como fórmula)
  const dados = valores.map(function (l, i) { return l.map(function (v, j) { return formulas[i][j] ? formulas[i][j] : v; }); });
  const r = orgOrdenar_(valores, modo);

  // células mescladas (ex.: nome/id de um aluno com vários métodos): lembra onde estavam dentro do bloco
  const blocoDe = {};
  r.blocos.forEach(function (b) { b.linhas.forEach(function (i) { blocoDe[i + 1] = b; }); });   // linha da planilha -> bloco
  const mesclas = [];
  rng.getMergedRanges().forEach(function (m) {
    if (m.getRow() < 2) return;
    const b = blocoDe[m.getRow()];
    if (b) mesclas.push({ b: b, deslocamento: m.getRow() - (b.ini + 1), col: m.getColumn(), nl: m.getNumRows(), nc: m.getNumColumns() });
  });

  const novas = r.ordem.map(function (i) { return dados[i]; });
  const mudou = r.ordem.some(function (i, k) { return i !== k + 1; }) || novas.length !== nL - 1;
  if (!mudou) return { blocos: r.blocos.length, mudou: false };
  while (novas.length < nL - 1) novas.push(new Array(nC).fill(''));   // linhas vazias descartadas ficam no fim

  aba.getRange(2, 1, nL - 1, nC).breakApart();
  aba.getRange(2, 1, nL - 1, nC).setValues(novas);
  mesclas.forEach(function (m) { aba.getRange(m.b.novoIni + 1 + m.deslocamento, m.col, m.nl, m.nc).merge(); });
  return { blocos: r.blocos.length, mudou: true };
}

function ORGANIZAR_planilha() {
  const lock = LockService.getScriptLock();
  if (!lock.tryLock(30000)) { orgAviso_('Tem outra operação mexendo na planilha agora. Tente de novo em instantes.'); return; }
  const msgs = [];
  try {
    let ss = null;
    try { ss = SpreadsheetApp.getActiveSpreadsheet(); } catch (e) { /* projeto sem planilha vinculada */ }
    if (!ss && typeof planilha_ === 'function') ss = planilha_();
    ORG.ABAS.forEach(function (cfg) {
      let aba = ss.getSheetByName(cfg.nome);
      if (!aba) { const alvo = orgChave_(cfg.nome); ss.getSheets().forEach(function (s) { if (!aba && orgChave_(s.getName()) === alvo) aba = s; }); }
      if (!aba) { msgs.push('• ' + cfg.nome + ': aba não encontrada.'); return; }
      try {
        const r = orgOrganizarAba_(aba, cfg.modo);
        msgs.push('• ' + cfg.nome + ': ' + (r.mudou ? 'reorganizada (' + r.blocos + ')' : 'já estava organizada (' + r.blocos + ')') + '.');
      } catch (e) { msgs.push('• ' + cfg.nome + ': NÃO reorganizada — ' + (e && e.message || e)); }
    });
    SpreadsheetApp.flush();
  } finally { lock.releaseLock(); }
  orgAviso_(msgs.join('\n'));
}

function orgAviso_(m) {
  Logger.log(m);
  try { SpreadsheetApp.getUi().alert('Reorganizar planilha', m, SpreadsheetApp.getUi().ButtonSet.OK); } catch (e) { /* sem interface (rodando pelo editor) */ }
}
