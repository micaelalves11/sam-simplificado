// ============================================================
// WebApp.gs — site de lançamento de lições (parte do servidor)
// Autossuficiente. Funções que terminam em "_" são
// privadas: o navegador NÃO consegue chamá-las. Só as "api..." são públicas.
// ============================================================

const SAMAPP = {
  ABA_USUARIOS: 'ID Usuários',
  ABA_METODOS: 'ID Métodos',
  ABA_ALUNOS: 'Alunos Método',
  ABA_ALUNOS_MSA: 'Alunos MSA',
  ABA_ESCALAS: 'ID Escalas',
  ABA_REGISTROS: 'Registros',
  ABA_PERMISSOES: 'Permissões',
  ABA_CONGREGACOES: 'Congregações',
  BASE: 'https://musical.congregacao.org.br',
  // Usado só se o projeto NÃO tiver a constante SHEET_ID (do Código.gs). Confira com o endereço da sua planilha.
  PLANILHA_ID: 'COLE_AQUI_O_ID_DA_SUA_PLANILHA',
  TZ: 'America/Sao_Paulo',
  TOKEN_SEG: 21600, // sessão de 6 horas
  CAB_REGISTROS: ['id_registro', 'criado_em', 'criado_por', 'instrutor_email', 'congregacao',
    'id_turma', 'nome_turma', 'id_membro', 'nome_aluno', 'data_licao', 'id_material',
    'nome_material', 'pagina1', 'pagina2', 'licao1', 'licao2', 'observacoes', 'ciclo',
    'status', 'retorno_sam', 'enviado_em', 'id_aula',
    'tipo', 'fase_de', 'fase_ate', 'claves', 'presentes', 'hinos', 'escalas', 'nota']
};

// Ícone da aba do navegador: endereço público (https) de uma imagem PNG, por exemplo o link "raw" do favicon.png no GitHub.
// Deixe vazio para não usar ícone.
const FAVICON_URL = '';

function doGet() {
  const saida = HtmlService.createHtmlOutputFromFile('Index')
    .setTitle('SAM Simplificado')
    .addMetaTag('viewport', 'width=device-width, initial-scale=1');
  if (FAVICON_URL) saida.setFaviconUrl(FAVICON_URL);
  return saida;
}

// Porta de entrada para a tela hospedada fora do Apps Script (GitHub Pages).
// Recebe {fn, args} e só executa funções públicas "api...". Responde sempre JSON.
function doPost(e) {
  let saida;
  try {
    const req = JSON.parse((e && e.postData && e.postData.contents) || '{}');
    const nome = String(req.fn || '');
    const f = /^api[A-Za-z0-9_]*$/.test(nome) ? globalThis[nome] : null;
    if (typeof f !== 'function') throw new Error('Função inválida.');
    saida = f.apply(null, Array.isArray(req.args) ? req.args : []);
  } catch (err) {
    saida = { ok: false, erro: String((err && err.message) || err) };
  }
  return ContentService.createTextOutput(JSON.stringify(saida === undefined ? { ok: true } : saida)).setMimeType(ContentService.MimeType.JSON);
}

// ---------- utilitários ----------

function txt_(v) {
  if (v instanceof Date) return Utilities.formatDate(v, SAMAPP.TZ, 'dd/MM/yyyy');
  return String(v == null ? '' : v).trim();
}

function normKey_(s) {
  return String(s == null ? '' : s).normalize('NFD').replace(/[̀-ͯ]/g, '')
    .toLowerCase().trim().replace(/\s+/g, '_');
}

function emails_(v) {
  return String(v == null ? '' : v).toLowerCase().split(/[\s,;]+/)
    .filter(function (x) { return x.indexOf('@') > 0; });
}

function planilha_() {
  const id = (typeof SHEET_ID !== 'undefined' && SHEET_ID) ? SHEET_ID : SAMAPP.PLANILHA_ID;
  return SpreadsheetApp.openById(id);
}

function aba_(ss, nome) {
  const direta = ss.getSheetByName(nome);
  if (direta) return direta;
  const alvo = normKey_(nome);
  const todas = ss.getSheets();
  for (let i = 0; i < todas.length; i++) if (normKey_(todas[i].getName()) === alvo) return todas[i];
  return null;
}

function lerTabela_(aba, nome) {
  if (!aba) throw new Error('Não achei a aba "' + nome + '" na planilha.');
  const v = aba.getDataRange().getValues();
  if (!v.length) return [];
  const cab = v[0].map(normKey_);
  const out = [];
  for (let i = 1; i < v.length; i++) {
    const o = {};
    cab.forEach(function (c, j) { if (c) o[c] = v[i][j]; });
    out.push(o);
  }
  return out;
}

function responder_(fn) {
  try {
    const r = fn();
    return Object.assign({ ok: true }, r || {});
  } catch (e) {
    return { ok: false, erro: String((e && e.message) || e) };
  }
}

function comLock_(fn) {
  const lock = LockService.getScriptLock();
  lock.waitLock(25000);
  try { return fn(); } finally { lock.releaseLock(); }
}

function hojeISO_() { return Utilities.formatDate(new Date(), SAMAPP.TZ, 'yyyy-MM-dd'); }
function agora_() { return Utilities.formatDate(new Date(), SAMAPP.TZ, 'yyyy-MM-dd HH:mm:ss'); }

function dataNum_(br) {
  const m = String(br).match(/^(\d{2})\/(\d{2})\/(\d{4})$/);
  return m ? Number(m[3] + m[2] + m[1]) : 0;
}

function cicloDe_(br) {
  const m = String(br).match(/^(\d{2})\/(\d{2})\/(\d{4})$/);
  return m ? m[3] + '-' + m[2] : '';
}

// ---------- planilha: usuários, alunos, registros ----------

function usuarios_() {
  const linhas = lerTabela_(aba_(planilha_(), SAMAPP.ABA_USUARIOS), SAMAPP.ABA_USUARIOS);
  return linhas.map(function (r) {
    return {
      nome: txt_(r.nome), login: txt_(r.login_sam), senha: txt_(r.senha_sam),
      idInstrutor: txt_(r.id_instrutor), cargo: txt_(r.cargo),
      // vale o e-mail da coluna login_sam (B) e também o da coluna acesso (E)
      emails: emails_(r.login_sam).concat(emails_(r.acesso).filter(function (e) { return emails_(r.login_sam).indexOf(e) < 0; }))
    };
  }).filter(function (u) { return u.nome; });
}

function usuarioPorEmail_(email) {
  const lista = usuarios_();
  for (let i = 0; i < lista.length; i++) if (lista[i].emails.indexOf(email) >= 0) return lista[i];
  return null;
}

// ---------- aba Congregações: nome exibido ----------
// A = nome_original (igual ao da planilha de alunos), B = nome_exibido (o que aparece no site)
function nomesExibidos_() {
  const aba = aba_(planilha_(), SAMAPP.ABA_CONGREGACOES);
  const mapa = {};
  if (!aba) return mapa;
  lerTabela_(aba, SAMAPP.ABA_CONGREGACOES).forEach(function (r) {
    const a = normInstr_(r.nome_original), b = txt_(r.nome_exibido);
    if (a && b) mapa[a] = b;
  });
  return mapa;
}

// ---------- aba Permissões: caixas de seleção por e-mail ----------
function marcado_(v) {
  if (v === true) return true;
  const t = normInstr_(v);
  return t === 'TRUE' || t === 'VERDADEIRO' || t === 'SIM' || t === 'X' || t === '1';
}
// { enviar_sam, simular_envio, alterar_data, lista_presenca } — sem e-mail na aba = tudo falso
function permissoes_(email) {
  const out = { enviar_sam: false, simular_envio: false, alterar_data: false, lista_presenca: false };
  const aba = aba_(planilha_(), SAMAPP.ABA_PERMISSOES);
  if (!aba) return out;
  const alvo = String(email || '').toLowerCase().trim();
  lerTabela_(aba, SAMAPP.ABA_PERMISSOES).forEach(function (r) {
    if (emails_(r.email).indexOf(alvo) < 0) return;
    out.enviar_sam = out.enviar_sam || marcado_(r.enviar_sam);
    out.simular_envio = out.simular_envio || marcado_(r.simular_envio);
    out.alterar_data = out.alterar_data || marcado_(r.alterar_data);
    out.lista_presenca = out.lista_presenca || marcado_(r.lista_presenca);
  });
  return out;
}
function exigirPermissao_(email, chave, texto) {
  if (!permissoes_(email)[chave]) throw new Error('Você não tem permissão para ' + texto + '. Peça a um responsável para liberar na aba Permissões.');
}
// congregações em que o usuário enxerga alunos (Método ou MSA)
function congsVisiveis_(email) {
  const out = {};
  visiveis_(email).forEach(function (l) { out[l.congregacao] = true; });
  visiveisMsa_(email).forEach(function (o) { out[o.congregacao] = true; });
  return out;
}
// data (dd/mm/aaaa) depois de hoje?
function dataFutura_(br) { return dataNum_(br) > Number(hojeISO_().replace(/-/g, '')); }

// ---------- papéis ----------
// Encarregado de orquestra = quem tem esse cargo na aba ID Usuários. As congregações dele são as que aparecem
// na coluna "acesso" das abas Alunos Método / Alunos MSA com o e-mail dele.
function ehEncarregadoOrq_(u) {
  const c = normInstr_(u && u.cargo);
  return c.indexOf('ENCARREGAD') >= 0 && c.indexOf('ORQUESTRA') >= 0;
}
// texto para explicar por que alguém não é visto como encarregado
function motivoNaoEncarregado_(email, cong) {
  const u = usuarioPorEmail_(email);
  if (!u) return ' Seu e-mail não foi encontrado na aba ID Usuários.';
  if (!ehEncarregadoOrq_(u)) return ' Seu cargo na aba ID Usuários é "' + (u.cargo || 'vazio') + '" (precisa conter ENCARREGADOS DE ORQUESTRA).';
  return ' Seu e-mail não está na coluna acesso dos alunos desta congregação (' + cong + ').';
}
function congsEncarregado_(email) {
  const out = {};
  if (!ehEncarregadoOrq_(usuarioPorEmail_(email))) return out;
  visiveis_(email).forEach(function (l) { out[l.congregacao] = true; });
  visiveisMsa_(email).forEach(function (o) { out[o.congregacao] = true; });
  return out;
}
// o instrutor mexe só no que lançou; o encarregado, em tudo da congregação dele
function podeMexer_(email, r, congsEnc) {
  return r.instrutor_email === email || !!(congsEnc || congsEncarregado_(email))[r.congregacao];
}
// Quem enxerga o registro: mesma regra do cartão da aula
function acessoRegistro_(email) {
  const ids = {}, congs = {}, idsMsa = {}, congsMsa = {};
  visiveis_(email).forEach(function (l) { ids[l.id_membro] = true; congs[l.congregacao] = true; });
  visiveisMsa_(email).forEach(function (o) { idsMsa[o.id_membro] = true; congs[o.congregacao] = true; congsMsa[o.congregacao] = true; });
  return function (r) {
    if (r.tipo === 'presenca') return !!congs[r.congregacao];
    if (r.tipo === 'presenca_msa' || r.tipo === 'msa') return !!congsMsa[r.congregacao];
    if (r.tipo === 'msa_ind' || r.tipo === 'prova') return !!idsMsa[r.id_membro];
    return !!ids[r.id_membro];
  };
}

// Lê a aba "Alunos Método". Se uma célula estava mesclada (linha seguinte sem id),
// completa com os dados da linha de cima, desde que seja o mesmo aluno.
// Aba "ID Métodos" (instrumento | id_material | nome_material): instrumento (normalizado) -> [{id, nome}].
// Um instrumento pode ter mais de um método (ex.: Violoncelo): o aluno recebe todos e escolhe.
function normInstr_(s) {
  return String(s == null ? '' : s).normalize('NFD').replace(/[̀-ͯ]/g, '').toUpperCase().replace(/\s+/g, ' ').trim();
}
function metodosPorInstrumento_() {
  const aba = aba_(planilha_(), SAMAPP.ABA_METODOS);
  const mapa = {};
  if (!aba) return mapa;
  lerTabela_(aba, SAMAPP.ABA_METODOS).forEach(function (r) {
    const k = normInstr_(r.instrumento), id = txt_(r.id_material);
    if (!k || !id) return;
    const lista = mapa[k] || (mapa[k] = []);
    if (!lista.some(function (m) { return m.id === id; })) lista.push({ id: id, nome: txt_(r.nome_material) });
  });
  return mapa;
}

function alunosLinhas_() {
  const linhas = lerTabela_(aba_(planilha_(), SAMAPP.ABA_ALUNOS), SAMAPP.ABA_ALUNOS);
  const out = [];
  let ant = null;
  linhas.forEach(function (r) {
    const o = {
      id_membro: txt_(r.id_membro), nome: txt_(r.nome), congregacao: txt_(r.congregacao),
      id_material: txt_(r.id_material), nome_material: txt_(r.nome_material),
      id_turma: txt_(r.id_turma), curso: txt_(r.curso), nome_turma: txt_(r.nome_turma),
      horario: txt_(r.horario), acesso: txt_(r.acesso), instrumento: txt_(r.instrumento)
    };
    if (!o.nome && !o.id_membro) return;
    if (!o.id_membro && ant && o.nome === ant.nome) {
      ['id_membro', 'congregacao', 'id_turma', 'curso', 'nome_turma', 'horario', 'instrumento'].forEach(function (k) {
        if (!o[k]) o[k] = ant[k];
      });
    }
    ant = o;
    out.push(o);
  });
  // Método: se a linha não traz id_material, vem da aba ID Métodos pelo instrumento (ou pelo curso, se não houver instrumento).
  const porInstr = metodosPorInstrumento_(), final = [];
  out.forEach(function (o) {
    if (o.id_material) { final.push(o); return; }
    const lista = porInstr[normInstr_(o.instrumento || o.curso)] || [];
    if (!lista.length) { final.push(o); return; }
    lista.forEach(function (m) { final.push(Object.assign({}, o, { id_material: m.id, nome_material: m.nome })); });
  });
  return final;
}

function visiveis_(email) {
  return alunosLinhas_().filter(function (o) {
    // id_turma pode ficar vazio: aluno sem turma (a lição dele é lançada direto, como individual)
    return o.id_membro && emails_(o.acesso).indexOf(email) >= 0;
  });
}

// ---------- MSA (aula em grupo) ----------

const CLAVES_MSA = ['Sol', 'Dó', 'Fá'];

// 61 fases do SAM, na ordem: 1.1 ... 16.3
function fasesMsa_() {
  const n = { 1: 6, 2: 6, 3: 5, 4: 7, 5: 5, 6: 7, 7: 7, 8: 2, 9: 1, 10: 1, 11: 4, 12: 2, 13: 1, 14: 1, 15: 3, 16: 3 };
  const out = [];
  Object.keys(n).map(Number).sort(function (a, b) { return a - b; }).forEach(function (g) {
    for (let i = 1; i <= n[g]; i++) out.push(g + '.' + i);
  });
  return out;
}

// Lê a aba "Alunos MSA" (mesmas colunas da aba Alunos Método; id_material não é necessário).
// Se a aba não existir ou estiver vazia, devolve lista vazia (o MSA simplesmente não aparece).
function alunosMsaLinhas_() {
  const aba = aba_(planilha_(), SAMAPP.ABA_ALUNOS_MSA);
  if (!aba) return [];
  const linhas = lerTabela_(aba, SAMAPP.ABA_ALUNOS_MSA);
  const out = [];
  let ant = null;
  linhas.forEach(function (r) {
    const o = {
      id_membro: txt_(r.id_membro), nome: txt_(r.nome), congregacao: txt_(r.congregacao),
      id_turma: txt_(r.id_turma), curso: txt_(r.curso), nome_turma: txt_(r.nome_turma),
      horario: txt_(r.horario), acesso: txt_(r.acesso), temAcesso: r.acesso !== undefined
    };
    if (!o.nome && !o.id_membro) return;
    if (!o.id_membro && ant && o.nome === ant.nome) {
      ['id_membro', 'congregacao', 'id_turma', 'curso', 'nome_turma', 'horario'].forEach(function (k) { if (!o[k]) o[k] = ant[k]; });
    }
    ant = o;
    out.push(o);
  });
  return out;
}

// Alunos MSA que este e-mail pode ver. Com coluna "acesso": vale o e-mail dela.
// Sem a coluna: vale a congregação em que o e-mail já tem alunos de método.
function visiveisMsa_(email) {
  // id_turma pode ficar vazio: aluno de MSA sem turma (lição direta, individual)
  const todas = alunosMsaLinhas_().filter(function (o) { return o.id_membro; });
  if (!todas.length) return [];
  if (todas[0].temAcesso) return todas.filter(function (o) { return emails_(o.acesso).indexOf(email) >= 0; });
  const congs = {};
  visiveis_(email).forEach(function (v) { congs[v.congregacao] = true; });
  return todas.filter(function (o) { return congs[o.congregacao]; });
}

// Turmas MSA visíveis: { id_turma: { id, nome, curso, horario, congregacao, alunos: [{id,nome}] } }
function turmasMsa_(email) {
  const t = {};
  visiveisMsa_(email).forEach(function (o) {
    if (!o.id_turma) return;
    const x = t[o.id_turma] || (t[o.id_turma] = { id: o.id_turma, nome: o.nome_turma, curso: o.curso, horario: o.horario, congregacao: o.congregacao, alunos: [] });
    if (!x.alunos.some(function (a) { return a.id === o.id_membro; })) x.alunos.push({ id: o.id_membro, nome: o.nome });
  });
  return t;
}

// Escalas da aba "ID Escalas" (colunas: id_escala, escala, tipo). Se a aba não existir, a lista vem vazia.
function escalasSam_() {
  const aba = aba_(planilha_(), SAMAPP.ABA_ESCALAS);
  if (!aba) return [];
  return lerTabela_(aba, SAMAPP.ABA_ESCALAS).map(function (r) {
    return { id: txt_(r.id_escala), nome: txt_(r.escala), tipo: txt_(r.tipo) };
  }).filter(function (e) { return /^\d+$/.test(e.id) && e.nome; });
}

function registrosAba_() {
  const ss = planilha_();
  let aba = aba_(ss, SAMAPP.ABA_REGISTROS);
  if (!aba) aba = ss.insertSheet(SAMAPP.ABA_REGISTROS);
  const ult = aba.getLastColumn();
  // Aceita os nomes de coluna que você já usa (usuario, data_aula, pagina_inicial...).
  const APELIDO = { usuario: 'instrutor_email', data_aula: 'data_licao', pagina_inicial: 'pagina1',
    pagina_final: 'pagina2', licao_inicial: 'licao1', licao_final: 'licao2' };
  let cab = ult > 0 ? aba.getRange(1, 1, 1, ult).getValues()[0].map(function (c) {
    const k = normKey_(c);
    return APELIDO[k] || k;
  }) : [];
  const vazio = !cab.length || cab.every(function (c) { return !c; });
  if (vazio) {
    cab = SAMAPP.CAB_REGISTROS.slice();
    aba.getRange(1, 1, 1, cab.length).setValues([cab]);
  } else {
    const faltam = SAMAPP.CAB_REGISTROS.filter(function (c) { return cab.indexOf(c) < 0; });
    if (faltam.length) {
      aba.getRange(1, cab.length + 1, 1, faltam.length).setValues([faltam]);
      cab = cab.concat(faltam);
    }
  }
  return { aba: aba, cab: cab };
}

function lerRegistros_(ctx) {
  const ult = ctx.aba.getLastRow();
  if (ult < 2) return [];
  const v = ctx.aba.getRange(2, 1, ult - 1, ctx.cab.length).getValues();
  const out = [];
  v.forEach(function (linha) {
    const o = {};
    ctx.cab.forEach(function (c, j) { if (c) o[c] = txt_(linha[j]); });
    if (o.id_registro) out.push(o);
  });
  return out;
}

function regAnexar_(ctx, obj) {
  const row = Math.max(ctx.aba.getLastRow(), 1) + 1;
  const vals = ctx.cab.map(function (c) { return obj[c] == null ? '' : obj[c]; });
  const rg = ctx.aba.getRange(row, 1, 1, ctx.cab.length);
  rg.setNumberFormat('@');
  rg.setValues([vals]);
}

function regLinha_(ctx, id) {
  const ult = ctx.aba.getLastRow();
  if (ult < 2) return 0;
  const col = ctx.cab.indexOf('id_registro') + 1;
  const v = ctx.aba.getRange(2, col, ult - 1, 1).getValues();
  for (let i = 0; i < v.length; i++) if (txt_(v[i][0]) === id) return i + 2;
  return 0;
}

function regAtualizar_(ctx, id, campos) {
  const row = regLinha_(ctx, id);
  if (!row) throw new Error('Registro não encontrado (talvez já tenha sido excluído).');
  Object.keys(campos).forEach(function (k) {
    const i = ctx.cab.indexOf(k);
    if (i < 0) return;
    ctx.aba.getRange(row, i + 1).setNumberFormat('@').setValue(campos[k]);
  });
}

// ---------- sessão ----------

function sessao_(token) {
  const bruto = token ? CacheService.getScriptCache().get('tk_' + token) : null;
  if (!bruto) throw new Error('SESSAO_EXPIRADA');
  return JSON.parse(bruto);
}

// Entrada só pelo e-mail: se estiver na coluna "acesso" da aba Usuários, entra.
function apiEntrar(email) {
  return responder_(function () {
    const em = String(email || '').trim().toLowerCase();
    if (!em) throw new Error('Informe o e-mail.');
    const u = usuarioPorEmail_(em);
    if (!u) throw new Error('E-mail não cadastrado.');
    const cache = CacheService.getScriptCache();
    const token = Utilities.getUuid().replace(/-/g, '') + Utilities.getUuid().replace(/-/g, '');
    cache.put('tk_' + token, JSON.stringify({ email: em }), SAMAPP.TOKEN_SEG);
    return { token: token, email: em };
  });
}

function apiSair(token) {
  return responder_(function () {
    if (token) CacheService.getScriptCache().remove('tk_' + token);
    return {};
  });
}

// ---------- dados da tela ----------

function apiDados(token) {
  return responder_(function () {
    const email = sessao_(token).email;
    const u = usuarioPorEmail_(email);
    const linhas = visiveis_(email);
    const enc = congsEncarregado_(email);
    const exib = nomesExibidos_();

    const locs = {};
    function getLoc(chave) {
      const ex = exib[normInstr_(chave)];
      return locs[chave] || (locs[chave] = { chave: chave, nome: ex || chave.split(' - ')[0].trim(), exibido: !!ex, turmas: {}, alunos: {}, msa: [] });
    }
    linhas.forEach(function (l) {
      const loc = getLoc(l.congregacao);
      if (l.id_turma) loc.turmas[l.id_turma] = { id: l.id_turma, nome: l.nome_turma, curso: l.curso, horario: l.horario };
      const a = loc.alunos[l.id_membro] || (loc.alunos[l.id_membro] = {
        id: l.id_membro, nome: l.nome, id_turma: l.id_turma || '', instrumento: l.instrumento || '', metodos: []
      });
      if (l.id_material && !a.metodos.some(function (m) { return m.id === l.id_material; })) {
        a.metodos.push({ id: l.id_material, nome: l.nome_material });
      }
    });
    const tm = turmasMsa_(email);
    Object.keys(tm).forEach(function (k) {
      const t = tm[k];
      t.alunos.sort(function (a, b) { return a.nome.localeCompare(b.nome, 'pt-BR'); });
      getLoc(t.congregacao).msa.push({ id: t.id, nome: t.nome, curso: t.curso, horario: t.horario, alunos: t.alunos });
    });
    // todos os alunos de MSA da congregação (com e sem turma): é a lista da presença do MSA
    visiveisMsa_(email).forEach(function (o) {
      const loc = getLoc(o.congregacao);
      (loc.msaAlunos = loc.msaAlunos || []);
      if (!loc.msaAlunos.some(function (a) { return a.id === o.id_membro; })) loc.msaAlunos.push({ id: o.id_membro, nome: o.nome, id_turma: o.id_turma || '' });
    });
    // alunos de MSA sem turma (lição direta, individual)
    const semMsa = {};
    visiveisMsa_(email).forEach(function (o) {
      if (o.id_turma) return;
      const loc = getLoc(o.congregacao);
      (loc.msaSem = loc.msaSem || []);
      if (!loc.msaSem.some(function (a) { return a.id === o.id_membro; })) loc.msaSem.push({ id: o.id_membro, nome: o.nome });
    });

    const localidades = Object.keys(locs).map(function (k) {
      const loc = locs[k];
      const alunos = Object.keys(loc.alunos).map(function (i) { return loc.alunos[i]; })
        .sort(function (a, b) { return a.nome.localeCompare(b.nome, 'pt-BR'); });
      const turmas = Object.keys(loc.turmas).map(function (i) { return loc.turmas[i]; })
        .sort(function (a, b) { return (a.curso + a.nome).localeCompare(b.curso + b.nome, 'pt-BR'); });
      return { chave: loc.chave, nome: loc.nome, exibido: loc.exibido, turmas: turmas, alunos: alunos, msa: loc.msa, encarregado: !!enc[loc.chave],
        msaAlunos: (loc.msaAlunos || []).sort(function (a, b) { return a.nome.localeCompare(b.nome, 'pt-BR'); }),
        msaSem: (loc.msaSem || []).sort(function (a, b) { return a.nome.localeCompare(b.nome, 'pt-BR'); }) };
    }).sort(function (a, b) { return a.nome.localeCompare(b.nome, 'pt-BR'); });

    return {
      usuario: { nome: u ? u.nome : '', email: email, temLogin: !!(u && u.login && u.senha && u.idInstrutor), permissoes: permissoes_(email) },
      localidades: localidades, fases: fasesMsa_(), claves: CLAVES_MSA, escalas: escalasSam_()
    };
  });
}

function apiRegistros(token) {
  return responder_(function () {
    const email = sessao_(token).email;
    const ids = {}, congs = {};
    visiveis_(email).forEach(function (l) { ids[l.id_membro] = true; congs[l.congregacao] = true; });
    const tm = turmasMsa_(email);
    const idsMsa = {}, congsMsa = {};
    visiveisMsa_(email).forEach(function (o) { idsMsa[o.id_membro] = true; congs[o.congregacao] = true; congsMsa[o.congregacao] = true; });
    const enc = congsEncarregado_(email);
    const nomes = {};
    function nomeInstrutor(e) {
      if (!(e in nomes)) { const u = usuarioPorEmail_(e); nomes[e] = u && u.nome ? u.nome : e; }
      return nomes[e];
    }
    const todosRegs = lerRegistros_(registrosAba_());
    // presença do MSA (automática): não vira item na tela, mas a tela precisa saber quem está presente (provas)
    const presMsa = {};
    todosRegs.forEach(function (r) {
      if (r.tipo !== 'presenca_msa' || (r.status !== 'pendente' && r.status !== 'erro') || !congsMsa[r.congregacao]) return;
      const k = r.congregacao + '|' + r.data_licao, p = presMsa[k] || (presMsa[k] = { congregacao: r.congregacao, data: r.data_licao, ids: [] });
      String(r.presentes).split(',').filter(String).forEach(function (i) { if (p.ids.indexOf(i) < 0) p.ids.push(i); });
    });
    const lista = todosRegs.filter(function (r) {
      if (r.status !== 'pendente' && r.status !== 'erro') return false;
      // o cartão da aula aparece para todos que têm acesso à congregação/turma/aluno
      if (r.tipo === 'presenca') return !!congs[r.congregacao];
      if (r.tipo === 'presenca_msa') return false;   // a presença do MSA é automática e não aparece na tela
      if (r.tipo === 'msa') return !!congsMsa[r.congregacao];
      if (r.tipo === 'msa_ind' || r.tipo === 'prova') return !!idsMsa[r.id_membro];
      return !!ids[r.id_membro];
    }).map(function (r) {
      return {
        id: r.id_registro, tipo: (['msa', 'msa_ind', 'hino', 'escala', 'prova', 'presenca', 'presenca_msa'].indexOf(r.tipo) >= 0) ? r.tipo : 'metodo', nota: r.nota,
        hinos: r.hinos ? r.hinos.split(',') : [], escalas: r.escalas ? r.escalas.split(',') : [], congregacao: r.congregacao,
        id_membro: r.id_membro, aluno: r.nome_aluno, id_turma: r.id_turma,
        turma: r.nome_turma, data: r.data_licao, id_material: r.id_material, metodo: r.nome_material,
        p1: r.pagina1, p2: r.pagina2, l1: r.licao1, l2: r.licao2, obs: r.observacoes,
        fase_de: r.fase_de, fase_ate: r.fase_ate,
        claves: r.claves ? r.claves.split(',') : [], presentes: r.presentes ? r.presentes.split(',') : [],
        instrutor: nomeInstrutor(r.instrutor_email), meu: r.instrutor_email === email, pode: r.instrutor_email === email || !!enc[r.congregacao],
        status: r.status, retorno: r.retorno_sam, criado_em: r.criado_em
      };
    }).sort(function (a, b) {
      return (dataNum_(b.data) - dataNum_(a.data)) || (a.criado_em < b.criado_em ? 1 : -1);
    });
    // presença: um só item por aula (tipo + congregação + data), sem mostrar quem marcou cada aluno
    const unif = {}, saida = [];
    lista.forEach(function (r) {
      if (r.tipo !== 'presenca' && r.tipo !== 'presenca_msa') { saida.push(r); return; }
      const k = r.tipo + '|' + r.congregacao + '|' + r.data;
      const u = unif[k];
      if (!u) { r.ids = [r.id]; r.pode = true; r.instrutor = ''; unif[k] = r; saida.push(r); return; }
      u.ids.push(r.id);
      r.presentes.forEach(function (i) { if (u.presentes.indexOf(i) < 0) u.presentes.push(i); });
      if (r.status === 'erro') u.status = 'erro';
    });
    return { registros: saida, encarregado: Object.keys(enc), presMsa: Object.keys(presMsa).map(function (k) { return presMsa[k]; }) };
  });
}

// ---------- gravação ----------

function inteiro_(v, nome) {
  const s = String(v == null ? '' : v).trim();
  if (!/^\d{1,5}$/.test(s) || Number(s) < 1) throw new Error(nome + ' deve ser um número inteiro maior que zero.');
  return Number(s);
}

function dataBR_(iso) {
  const m = String(iso || '').match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (!m) throw new Error('Informe a data da lição.');
  const d = new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]));
  if (d.getFullYear() !== Number(m[1]) || d.getMonth() !== Number(m[2]) - 1 || d.getDate() !== Number(m[3])) {
    throw new Error('Data inválida.');
  }
  return m[3] + '/' + m[2] + '/' + m[1];
}

function apiSalvar(token, reg) {
  return responder_(function () {
    const email = sessao_(token).email;
    reg = reg || {};
    const idEdit = txt_(reg.id_registro);
    const visiveis = visiveis_(email);

    const data = dataBR_(reg.data);
    const p1 = inteiro_(reg.p1, 'Página inicial'), p2 = inteiro_(reg.p2, 'Página final');
    const l1 = inteiro_(reg.l1, 'Lição inicial'), l2 = inteiro_(reg.l2, 'Lição final');
    if (p1 > p2) throw new Error('A página inicial não pode ser maior que a final.');
    if (l1 > l2) throw new Error('A lição inicial não pode ser maior que a final.');
    const obs = String(reg.obs || '').replace(/\s+/g, ' ').trim();
    if (obs.length > 500) throw new Error('Observações: máximo de 500 caracteres.');

    return comLock_(function () {
      const ctx = registrosAba_();
      const regs = lerRegistros_(ctx);
      let existente = null;
      if (idEdit) {
        existente = regs.filter(function (r) { return r.id_registro === idEdit; })[0];
        if (existente && !podeMexer_(email, existente)) throw new Error('Só quem lançou este registro (ou o encarregado de orquestra) pode alterá-lo.');
        if (!existente) throw new Error('Registro não encontrado (talvez já tenha sido excluído).');
        if (existente.tipo === 'msa' || existente.tipo === 'msa_ind' || existente.tipo === 'hino' || existente.tipo === 'escala' || existente.tipo === 'prova' || existente.tipo === 'presenca') throw new Error('Este não é um registro de método.');
        if (existente.status !== 'pendente' && existente.status !== 'erro') {
          throw new Error('Este registro já foi enviado ao SAM e não pode mais ser alterado.');
        }
      }
      const idMembro = existente ? existente.id_membro : txt_(reg.id_membro);
      const idMat = txt_(reg.id_material);
      const linha = idMat && visiveis.filter(function (v) { return v.id_membro === idMembro && v.id_material === idMat; })[0];
      if (!linha) throw new Error(idMat ? 'Aluno ou método sem acesso para este e-mail.' : 'Este aluno não tem método cadastrado para o instrumento (aba ID Métodos).');
      // Todo aluno (com ou sem turma): a lição só vale se ele estiver com a presença marcada naquela data.
      if (presencaDe_(regs, existente ? existente.instrutor_email : email, linha.congregacao, data).indexOf(idMembro) < 0) {
        throw new Error('Marque a presença de ' + linha.nome + ' em ' + data + ' antes de lançar a lição.');
      }

      // O mesmo aluno pode ter mais de uma lição na mesma data. Só barra o registro IDÊNTICO
      // (mesmo método, páginas e lições), que quase sempre é clique duplo.
      const dup = regs.filter(function (r) {
        return r.id_membro === idMembro && r.data_licao === data && r.id_material === idMat &&
          r.pagina1 === String(p1) && r.pagina2 === String(p2) &&
          r.licao1 === String(l1) && r.licao2 === String(l2) && r.id_registro !== idEdit;
      })[0];
      if (dup) throw new Error('Já existe um registro idêntico a este (mesmo aluno, data, método, páginas e lições).');

      const campos = {
        data_licao: data, id_material: idMat, nome_material: linha.nome_material,
        pagina1: p1, pagina2: p2, licao1: l1, licao2: l2, observacoes: obs, ciclo: cicloDe_(data),
        status: 'pendente', retorno_sam: '', id_aula: ''
      };
      if (existente) {
        regAtualizar_(ctx, idEdit, campos);
        return { id: idEdit };
      }
      const id = 'R' + Utilities.formatDate(new Date(), SAMAPP.TZ, 'yyMMddHHmmss') +
        Math.floor(Math.random() * 90000 + 10000);
      regAnexar_(ctx, Object.assign({
        id_registro: id, criado_em: agora_(), criado_por: email, instrutor_email: email, congregacao: linha.congregacao,
        id_turma: linha.id_turma || '', nome_turma: linha.nome_turma || '', id_membro: idMembro, nome_aluno: linha.nome,
        enviado_em: ''
      }, campos));
      return { id: id };
    });
  });
}

function apiExcluir(token, idRegistro, confirmar) { return apiExcluirVarios(token, [idRegistro], confirmar); }

// Exclui vários registros pendentes de uma vez (uma aula inteira, por exemplo).
// Instrutor: só os dele. Encarregado de orquestra: qualquer um da congregação dele.
// Se uma presença apagada deixar lições (não marcadas) sem presença, avisa e só apaga com confirmar=true.
function apiExcluirVarios(token, ids, confirmar) {
  return responder_(function () {
    const email = sessao_(token).email;
    const enc = congsEncarregado_(email), vejo = acessoRegistro_(email);
    ids = (ids || []).map(txt_).filter(String);
    if (!ids.length) throw new Error('Selecione pelo menos um registro.');
    return comLock_(function () {
      const ctx = registrosAba_();
      const regs = lerRegistros_(ctx);
      const sel = {}, alvos = [];
      ids.forEach(function (id) {
        const r = regs.filter(function (x) { return x.id_registro === id; })[0];
        if (!r) throw new Error('Registro não encontrado (talvez já tenha sido excluído).');
        if (!vejo(r)) throw new Error('Sem acesso a este registro.');
        if (r.tipo !== 'presenca' && r.tipo !== 'presenca_msa' && !podeMexer_(email, r, enc)) throw new Error('Só quem lançou o registro (ou o encarregado de orquestra) pode excluí-lo.');
        if (r.status !== 'pendente' && r.status !== 'erro') throw new Error('Registro já enviado ao SAM: não pode ser excluído aqui.');
        sel[id] = true; alvos.push(r);
      });
      const extras = {}, conflito = [];
      // presença: o que sobra (de qualquer instrutor) na aula decide quais lições perdem a presença
      const grupos = {};
      alvos.filter(function (r) { return r.tipo === 'presenca' || r.tipo === 'presenca_msa'; }).forEach(function (pr) {
        grupos[pr.tipo + '|' + pr.congregacao + '|' + pr.data_licao] = pr;
      });
      Object.keys(grupos).forEach(function (k) {
        const pr = grupos[k], resto = [], saem = [];
        regs.forEach(function (x) {
          if (x.tipo !== pr.tipo || x.congregacao !== pr.congregacao || x.data_licao !== pr.data_licao) return;
          String(x.presentes).split(',').filter(String).forEach(function (i) { if (!sel[x.id_registro]) resto.push(i); else saem.push(i); });
        });
        const removidos = saem.filter(function (i) { return resto.indexOf(i) < 0; });
        dependentesPresenca_(regs, pr, removidos, !resto.length).forEach(function (d) {
          if (sel[d.id_registro] || extras[d.id_registro]) return;
          extras[d.id_registro] = true; conflito.push(descDependente_(d));
        });
      });
      if (conflito.length && !confirmar) return { conflito: conflito };
      apagarRegistros_(ctx, ids.concat(Object.keys(extras)));
      // aulas de grupo / lições individuais do MSA apagadas: tira da presença automática quem não tem mais nada naquela data
      const podar = {};
      alvos.forEach(function (r) {
        if (r.tipo !== 'msa' && r.tipo !== 'msa_ind') return;
        const k = r.congregacao + '|' + r.data_licao, c = podar[k] || (podar[k] = { cong: r.congregacao, data: r.data_licao, ids: [] });
        (r.tipo === 'msa' ? String(r.presentes).split(',').filter(String) : [r.id_membro]).forEach(function (i) { c.ids.push(i); });
      });
      Object.keys(podar).forEach(function (k) { presMsaPodar_(ctx, podar[k].cong, podar[k].data, podar[k].ids); });
      return { apagados: ids.length + conflito.length };
    });
  });
}

// Troca a data de TODA a aula (todos os instrutores) de uma congregação. Só quem tem a caixa alterar_data na aba Permissões.
// p: { congregacao, data (dd/mm/aaaa, a atual), nova_data (aaaa-mm-dd) }
function apiAlterarDataAula(token, p) {
  return responder_(function () {
    const email = sessao_(token).email;
    p = p || {};
    const cong = txt_(p.congregacao), antiga = txt_(p.data), nova = dataBR_(p.nova_data);
    exigirPermissao_(email, 'alterar_data', 'alterar a data da aula');
    if (!congsVisiveis_(email)[cong]) throw new Error('Você não tem acesso a esta congregação.');
    if (antiga === nova) throw new Error('A data nova é igual à atual.');
    return comLock_(function () {
      const ctx = registrosAba_();
      const regs = lerRegistros_(ctx);
      const pend = function (x) { return x.status === 'pendente' || x.status === 'erro'; };
      const ehPres = function (x) { return x.tipo === 'presenca' || x.tipo === 'presenca_msa'; };
      const mover = regs.filter(function (r) { return r.congregacao === cong && r.data_licao === antiga && pend(r); });
      if (!mover.length) throw new Error('Não há registros pendentes nessa aula (talvez já tenham sido enviados ou excluídos).');
      const destino = regs.filter(function (r) { return r.congregacao === cong && r.data_licao === nova; });
      // bloqueia só se algum registro ficaria IGUAL a um que já existe na data nova
      function chave(r) { return [r.tipo, r.id_membro, r.id_material, r.pagina1, r.pagina2, r.licao1, r.licao2, r.fase_de, r.fase_ate, r.claves, r.hinos, r.escalas, r.nota, r.tipo === 'msa' ? r.presentes : ''].join('|'); }
      const iguais = [];
      mover.filter(function (r) { return !ehPres(r); }).forEach(function (r) {
        if (destino.some(function (d) { return !ehPres(d) && chave(d) === chave(r); })) iguais.push(r.nome_aluno || 'Lição em grupo');
      });
      if (iguais.length) throw new Error('Já existe registro idêntico em ' + nova + ' (' + iguais.join(', ') + '). Nada foi alterado.');
      // presenças do mesmo instrutor na data nova são unidas
      const unir = [];
      mover.filter(ehPres).forEach(function (pr) {
        const alvo = destino.filter(function (d) { return d.tipo === pr.tipo && d.instrutor_email === pr.instrutor_email; })[0];
        if (alvo && !pend(alvo)) throw new Error('Já existe presença enviada ao SAM em ' + nova + '. Nada foi alterado.');
        unir.push({ pr: pr, alvo: alvo });
      });
      unir.forEach(function (u) {
        if (!u.alvo) return;
        const ids = String(u.alvo.presentes).split(',').filter(String);
        String(u.pr.presentes).split(',').filter(String).forEach(function (i) { if (ids.indexOf(i) < 0) ids.push(i); });
        regAtualizar_(ctx, u.alvo.id_registro, { presentes: ids.join(',') });
      });
      const unidas = {};
      unir.forEach(function (u) { if (u.alvo) unidas[u.pr.id_registro] = true; });
      mover.forEach(function (r) {
        if (unidas[r.id_registro]) return;
        regAtualizar_(ctx, r.id_registro, { data_licao: nova, ciclo: cicloDe_(nova), status: 'pendente', retorno_sam: '' });
      });
      apagarRegistros_(ctx, Object.keys(unidas));
      // aviso: lição cujo aluno não está na presença da data nova
      const depois = lerRegistros_(ctx), avisos = [];
      mover.forEach(function (r) {
        if (unidas[r.id_registro] || ehPres(r) || !r.id_membro || r.tipo === 'hino' || r.tipo === 'escala' || r.tipo === 'prova') return;
        const ids = r.tipo === 'msa_ind' ? presencaMsaDe_(depois, r.instrutor_email, cong, nova) : presencaDe_(depois, r.instrutor_email, cong, nova);
        if (ids.indexOf(r.id_membro) < 0) avisos.push(r.nome_aluno + ' está sem presença em ' + nova + ' (marque a presença antes de enviar).');
      });
      return { movidos: mover.length, avisos: avisos };
    });
  });
}

// ---------- Presença (Método e MSA) ----------
function TIPOS_REG_METODO_(r) { return ['msa', 'msa_ind', 'hino', 'escala', 'prova', 'presenca', 'presenca_msa'].indexOf(r.tipo) < 0; }

// ids dos alunos com presença marcada (por este instrutor) numa congregação e data (dd/mm/aaaa)
function presencaDe_(regs, email, congregacao, dataBR) {
  const ids = [];
  regs.forEach(function (r) {
    if (r.tipo === 'presenca' && r.congregacao === congregacao && r.data_licao === dataBR) {
      String(r.presentes).split(',').forEach(function (i) { if (i && ids.indexOf(i) < 0) ids.push(i); });
    }
  });
  return ids;
}

// idem para uma turma de MSA
function presencaMsaDe_(regs, email, congregacao, dataBR) {
  const ids = [];
  regs.forEach(function (r) {
    if (r.tipo === 'presenca_msa' && r.congregacao === congregacao && r.data_licao === dataBR) {
      String(r.presentes).split(',').forEach(function (i) { if (i && ids.indexOf(i) < 0) ids.push(i); });
    }
  });
  return ids;
}

// Lições que dependem de uma presença e deixam de valer se os alunos "removidos" saírem dela.
// (lições do MESMO instrutor, mesma data, ainda não enviadas). Se a presença ficar vazia, a lição em grupo também cai.
function dependentesPresenca_(regs, pr, removidos, ficaVazia) {
  const pend = function (x) { return x.status === 'pendente' || x.status === 'erro'; };
  return regs.filter(function (x) {
    if (x.data_licao !== pr.data_licao || !pend(x)) return false;   // lições de qualquer instrutor dependem da presença da aula
    if (pr.tipo === 'presenca') {
      return TIPOS_REG_METODO_(x) && x.congregacao === pr.congregacao && removidos.indexOf(x.id_membro) >= 0;
    }
    if (x.congregacao !== pr.congregacao) return false;
    if (x.tipo === 'msa_ind') return removidos.indexOf(x.id_membro) >= 0;
    return x.tipo === 'msa' && ficaVazia;
  });
}
function descDependente_(x) {
  if (x.tipo === 'msa') return { id: x.id_registro, aluno: 'Lição em grupo de MSA' };
  return { id: x.id_registro, aluno: x.nome_aluno, tipo: x.tipo === 'msa_ind' ? 'MSA' : 'Método' };
}
function apagarRegistros_(ctx, idsReg) {
  idsReg.forEach(function (id) { const row = regLinha_(ctx, id); if (row) ctx.aba.deleteRow(row); });
}

// Grava (ou substitui) uma presença. cfg: { tipo, igual(r), campos, permitidos{id:true}, modelo }
function salvarPresencaGen_(email, cfg, data, idsEntrada, confirmar, dono) {
  // A presença é uma só por aula (congregação + data), mesmo marcada por instrutores diferentes.
  // Por baixo cada aluno continua ligado a quem o marcou (o SAM abre a turma com o nome dele).
  if (dono) email = dono;
  const ids = [];
  (idsEntrada || []).forEach(function (i) { i = txt_(i); if (i && ids.indexOf(i) < 0) ids.push(i); });
  return comLock_(function () {
    const ctx = registrosAba_();
    const regs = lerRegistros_(ctx);
    const todas = regs.filter(function (r) { return r.tipo === cfg.tipo && cfg.igual(r) && r.data_licao === data; });
    const pend = function (r) { return r.status === 'pendente' || r.status === 'erro'; };
    const lista = function (r) { return String(r.presentes).split(',').filter(String); };
    const travados = [];
    todas.filter(function (r) { return !pend(r); }).forEach(function (r) { lista(r).forEach(function (i) { travados.push(i); }); });
    const antes = [];
    todas.forEach(function (r) { lista(r).forEach(function (i) { if (antes.indexOf(i) < 0) antes.push(i); }); });
    const removidos = antes.filter(function (i) { return ids.indexOf(i) < 0; });
    const novos = ids.filter(function (i) { return antes.indexOf(i) < 0; });
    if (removidos.some(function (i) { return travados.indexOf(i) >= 0; })) {
      throw new Error('A presença de ' + data + ' já foi enviada ao SAM para alguns alunos e não pode mais ser alterada aqui.');
    }
    novos.forEach(function (i) { if (!cfg.permitidos[i]) throw new Error('Aluno sem acesso ou fora desta ' + cfg.rotulo + '.'); });
    if (!ids.length && !antes.length) throw new Error('Marque pelo menos um aluno presente.');
    const deps = removidos.length ? dependentesPresenca_(regs, { tipo: cfg.tipo, congregacao: cfg.campos.congregacao || (todas[0] && todas[0].congregacao), data_licao: data }, removidos, !ids.length) : [];
    if (deps.length && !confirmar) return { conflito: deps.map(descDependente_) };
    if (deps.length) apagarRegistros_(ctx, deps.map(function (d) { return d.id_registro; }));
    // tira quem saiu do registro de quem o marcou; registros que esvaziam são apagados
    const apagar = [];
    todas.filter(pend).forEach(function (r) {
      const resto = lista(r).filter(function (i) { return removidos.indexOf(i) < 0; });
      if (!resto.length) apagar.push(r.id_registro);
      else if (resto.length !== lista(r).length) regAtualizar_(ctx, r.id_registro, { presentes: resto.join(',') });
    });
    // quem foi marcado agora fica no registro de quem marcou
    let id = '';
    const meu = todas.filter(function (r) { return pend(r) && r.instrutor_email === email; })[0];
    if (novos.length) {
      if (meu && apagar.indexOf(meu.id_registro) < 0) {
        const atual = lista(meu).filter(function (i) { return removidos.indexOf(i) < 0; });
        regAtualizar_(ctx, meu.id_registro, { presentes: atual.concat(novos).join(','), status: 'pendente', retorno_sam: '' });
        id = meu.id_registro;
      } else {
        id = 'R' + Utilities.formatDate(new Date(), SAMAPP.TZ, 'yyMMddHHmmss') + Math.floor(Math.random() * 90000 + 10000);
        regAnexar_(ctx, Object.assign({
          id_registro: id, criado_em: agora_(), criado_por: email, instrutor_email: email,
          data_licao: data, ciclo: cicloDe_(data), tipo: cfg.tipo, presentes: novos.join(','), status: 'pendente', retorno_sam: '', enviado_em: ''
        }, cfg.campos));
        if (meu && apagar.indexOf(meu.id_registro) >= 0) apagar.splice(apagar.indexOf(meu.id_registro), 1);
      }
    }
    if (apagar.length) apagarRegistros_(ctx, apagar);
    if (!ids.length) return { removida: true, removidas: deps.length };
    return { id: id || (meu ? meu.id_registro : (todas[0] || {}).id_registro), removidas: deps.length };
  });
}

// Presença do MÉTODO de uma congregação numa data. Só alunos COM turma entram.
// reg: { congregacao, data (yyyy-mm-dd), presentes: [id_membro], confirmar? }
// Dono da presença que está sendo editada: o próprio usuário, ou (se for o encarregado) quem a marcou.
function donoPresenca_(email, reg, cong) { return email; }

function apiSalvarPresenca(token, reg) {
  return responder_(function () {
    const email = sessao_(token).email;
    reg = reg || {};
    const data = dataBR_(reg.data);
    const cong = txt_(reg.congregacao);
    const dono = donoPresenca_(email, reg, cong);
    const permitidos = {};
    visiveis_(email).forEach(function (l) { if (l.congregacao === cong) permitidos[l.id_membro] = true; });
    return salvarPresencaGen_(email, {
      tipo: 'presenca', rotulo: 'congregação', permitidos: permitidos,
      igual: function (r) { return r.congregacao === cong; }, campos: { congregacao: cong }
    }, data, reg.presentes, !!reg.confirmar, dono);
  });
}

// Presença do MSA de uma congregação numa data (todos os alunos de MSA, com ou sem turma).
// reg: { congregacao, data (yyyy-mm-dd), presentes: [id_membro], confirmar? }
function apiSalvarPresencaMsa(token, reg) {
  return responder_(function () {
    const email = sessao_(token).email;
    reg = reg || {};
    const data = dataBR_(reg.data);
    const cong = txt_(reg.congregacao);
    const dono = donoPresenca_(email, reg, cong);
    const permitidos = {};
    visiveisMsa_(email).forEach(function (o) { if (o.congregacao === cong) permitidos[o.id_membro] = true; });
    return salvarPresencaGen_(email, {
      tipo: 'presenca_msa', rotulo: 'congregação', permitidos: permitidos,
      igual: function (r) { return r.congregacao === cong; }, campos: { congregacao: cong }
    }, data, reg.presentes, !!reg.confirmar, dono);
  });
}

// Registro de PROVA de MSA (individual): fases + nota. mtd_type fixo 1 (MSA). Alunos: aba Alunos MSA.
// reg: { id_registro?, id_membro, data, fase_de, fase_ate, nota, obs }
function apiSalvarProva(token, reg) {
  return responder_(function () {
    const email = sessao_(token).email;
    reg = reg || {};
    const idEdit = txt_(reg.id_registro);
    const data = dataBR_(reg.data);
    const fases = fasesMsa_();
    const fd = txt_(reg.fase_de), fa = txt_(reg.fase_ate);
    if (fases.indexOf(fd) < 0 || fases.indexOf(fa) < 0) throw new Error('Escolha a fase inicial e a final.');
    if (fases.indexOf(fd) > fases.indexOf(fa)) throw new Error('A fase inicial não pode vir depois da final.');
    const notaTxt = txt_(reg.nota).replace('.', ',');
    if (!/^\d{1,3}(,\d{1,2})?$/.test(notaTxt)) throw new Error('Informe a nota só com números (pode usar vírgula, como 7,50).');
    const obs = String(reg.obs || '').replace(/\s+/g, ' ').trim();
    if (obs.length > 500) throw new Error('Observações: máximo de 500 caracteres.');
    const idMembro = txt_(reg.id_membro);
    const linha = visiveisMsa_(email).filter(function (o) { return o.id_membro === idMembro; })[0];
    if (!linha) throw new Error('Aluno sem acesso para este e-mail.');
    return comLock_(function () {
      const ctx = registrosAba_();
      const regs = lerRegistros_(ctx);
      let existente = null;
      if (idEdit) {
        existente = regs.filter(function (r) { return r.id_registro === idEdit; })[0];
        if (existente && !podeMexer_(email, existente)) throw new Error('Só quem lançou este registro (ou o encarregado de orquestra) pode alterá-lo.');
        if (!existente || existente.tipo !== 'prova') throw new Error('Registro não encontrado (talvez já tenha sido excluído).');
        if (existente.status !== 'pendente' && existente.status !== 'erro') throw new Error('Este registro já foi enviado ao SAM e não pode mais ser alterado.');
      }
      const dup = regs.filter(function (r) {
        return r.tipo === 'prova' && r.id_membro === idMembro && r.data_licao === data && r.fase_de === fd && r.fase_ate === fa &&
          r.nota === notaTxt && r.id_registro !== idEdit;
      })[0];
      if (dup) throw new Error('Já existe uma prova idêntica a esta (mesmo aluno, data, fases e nota).');
      const campos = {
        data_licao: data, id_material: '', nome_material: 'Prova MSA', pagina1: '', pagina2: '', licao1: '', licao2: '',
        observacoes: obs, ciclo: cicloDe_(data), status: 'pendente', retorno_sam: '', id_aula: '',
        tipo: 'prova', fase_de: fd, fase_ate: fa, claves: '', presentes: '', hinos: '', escalas: '', nota: notaTxt
      };
      if (existente) { regAtualizar_(ctx, idEdit, campos); return { id: idEdit }; }
      const id = 'R' + Utilities.formatDate(new Date(), SAMAPP.TZ, 'yyMMddHHmmss') + Math.floor(Math.random() * 90000 + 10000);
      regAnexar_(ctx, Object.assign({
        id_registro: id, criado_em: agora_(), criado_por: email, instrutor_email: email, congregacao: linha.congregacao,
        id_turma: linha.id_turma, nome_turma: linha.nome_turma, id_membro: idMembro, nome_aluno: linha.nome, enviado_em: ''
      }, campos));
      return { id: id };
    });
  });
}

// Registro de ESCALAS (individual): uma ou mais escalas de um aluno numa data.
// reg: { id_registro?, id_membro, data, escalas: ['1','2',...], obs }
function apiSalvarEscala(token, reg) {
  return responder_(function () {
    const email = sessao_(token).email;
    reg = reg || {};
    const idEdit = txt_(reg.id_registro);
    const data = dataBR_(reg.data);
    const todas = escalasSam_();
    const lista = [];
    (reg.escalas || []).forEach(function (e) {
      const id = txt_(e);
      if (!todas.some(function (x) { return x.id === id; })) throw new Error('Escala inválida.');
      if (lista.indexOf(id) < 0) lista.push(id);
    });
    if (!lista.length) throw new Error('Marque pelo menos uma escala.');
    lista.sort(function (a, b) { return Number(a) - Number(b); });
    const obs = String(reg.obs || '').replace(/\s+/g, ' ').trim();
    if (obs.length > 500) throw new Error('Observações: máximo de 500 caracteres.');
    const idMembro = txt_(reg.id_membro);
    const linha = visiveis_(email).filter(function (v) { return v.id_membro === idMembro; })[0];
    if (!linha) throw new Error('Aluno sem acesso para este e-mail.');
    function nomeDe(id) { return todas.filter(function (x) { return x.id === id; })[0].nome; }
    return comLock_(function () {
      const ctx = registrosAba_();
      const regs = lerRegistros_(ctx);
      let existente = null;
      if (idEdit) {
        existente = regs.filter(function (r) { return r.id_registro === idEdit; })[0];
        if (existente && !podeMexer_(email, existente)) throw new Error('Só quem lançou este registro (ou o encarregado de orquestra) pode alterá-lo.');
        if (!existente || existente.tipo !== 'escala') throw new Error('Registro não encontrado (talvez já tenha sido excluído).');
        if (existente.status !== 'pendente' && existente.status !== 'erro') throw new Error('Este registro já foi enviado ao SAM e não pode mais ser alterado.');
      }
      // O SAM recusa a MESMA escala na MESMA data para o mesmo aluno.
      regs.forEach(function (r) {
        if (r.tipo !== 'escala' || r.id_membro !== idMembro || r.data_licao !== data || r.id_registro === idEdit) return;
        String(r.escalas).split(',').forEach(function (e) {
          if (lista.indexOf(e) >= 0) throw new Error('A escala "' + nomeDe(e) + '" já foi registrada para este aluno em ' + data + '.');
        });
      });
      const campos = {
        data_licao: data, id_material: '3', nome_material: 'Escalas', pagina1: '', pagina2: '', licao1: '', licao2: '',
        observacoes: obs, ciclo: cicloDe_(data), status: 'pendente', retorno_sam: '', id_aula: '',
        tipo: 'escala', fase_de: '', fase_ate: '', claves: '', presentes: '', hinos: '', escalas: lista.join(',')
      };
      if (existente) { regAtualizar_(ctx, idEdit, campos); return { id: idEdit }; }
      const id = 'R' + Utilities.formatDate(new Date(), SAMAPP.TZ, 'yyMMddHHmmss') + Math.floor(Math.random() * 90000 + 10000);
      regAnexar_(ctx, Object.assign({
        id_registro: id, criado_em: agora_(), criado_por: email, instrutor_email: email, congregacao: linha.congregacao,
        id_turma: linha.id_turma, nome_turma: linha.nome_turma, id_membro: idMembro, nome_aluno: linha.nome, enviado_em: ''
      }, campos));
      return { id: id };
    });
  });
}

// Registro de HINOS (individual): vários hinos de um aluno numa data, cada um com voz P (principal) ou A (alternativa).
// reg: { id_registro?, id_membro, data, hinos: ['P-1','A-1',...], obs }
function apiSalvarHino(token, reg) {
  return responder_(function () {
    const email = sessao_(token).email;
    reg = reg || {};
    const idEdit = txt_(reg.id_registro);
    const data = dataBR_(reg.data);
    const lista = [];
    (reg.hinos || []).forEach(function (h) {
      const m = String(h).trim().match(/^([PA])-(\d{1,3})$/);
      if (!m || Number(m[2]) < 1 || Number(m[2]) > 480) throw new Error('Hino inválido: o número deve ser de 1 a 480.');
      const item = m[1] + '-' + Number(m[2]);
      if (lista.indexOf(item) >= 0) throw new Error('O hino ' + Number(m[2]) + ' (' + (m[1] === 'P' ? 'principal' : 'alternativa') + ') foi informado duas vezes.');
      lista.push(item);
    });
    if (!lista.length) throw new Error('Adicione pelo menos um hino (número e voz, depois o botão +).');
    const obs = String(reg.obs || '').replace(/\s+/g, ' ').trim();
    if (obs.length > 500) throw new Error('Observações: máximo de 500 caracteres.');
    const idMembro = txt_(reg.id_membro);
    const linha = visiveis_(email).filter(function (v) { return v.id_membro === idMembro; })[0];
    if (!linha) throw new Error('Aluno sem acesso para este e-mail.');
    return comLock_(function () {
      const ctx = registrosAba_();
      const regs = lerRegistros_(ctx);
      let existente = null;
      if (idEdit) {
        existente = regs.filter(function (r) { return r.id_registro === idEdit; })[0];
        if (existente && !podeMexer_(email, existente)) throw new Error('Só quem lançou este registro (ou o encarregado de orquestra) pode alterá-lo.');
        if (!existente || existente.tipo !== 'hino') throw new Error('Registro não encontrado (talvez já tenha sido excluído).');
        if (existente.status !== 'pendente' && existente.status !== 'erro') throw new Error('Este registro já foi enviado ao SAM e não pode mais ser alterado.');
      }
      // O SAM recusa o mesmo hino com a mesma voz na MESMA data para o mesmo aluno.
      regs.forEach(function (r) {
        if (r.tipo !== 'hino' || r.id_membro !== idMembro || r.data_licao !== data || r.id_registro === idEdit) return;
        String(r.hinos).split(',').forEach(function (h) {
          if (lista.indexOf(h) >= 0) {
            throw new Error('O hino ' + h.split('-')[1] + ' (' + (h[0] === 'P' ? 'principal' : 'alternativa') + ') já foi registrado para este aluno em ' + data + '.');
          }
        });
      });
      const campos = {
        data_licao: data, id_material: '', nome_material: 'Hinos', pagina1: '', pagina2: '', licao1: '', licao2: '',
        observacoes: obs, ciclo: cicloDe_(data), status: 'pendente', retorno_sam: '', id_aula: '',
        tipo: 'hino', fase_de: '', fase_ate: '', claves: '', presentes: '', hinos: lista.join(',')
      };
      if (existente) { regAtualizar_(ctx, idEdit, campos); return { id: idEdit }; }
      const id = 'R' + Utilities.formatDate(new Date(), SAMAPP.TZ, 'yyMMddHHmmss') + Math.floor(Math.random() * 90000 + 10000);
      regAnexar_(ctx, Object.assign({
        id_registro: id, criado_em: agora_(), criado_por: email, instrutor_email: email, congregacao: linha.congregacao,
        id_turma: linha.id_turma, nome_turma: linha.nome_turma, id_membro: idMembro, nome_aluno: linha.nome, enviado_em: ''
      }, campos));
      return { id: id };
    });
  });
}

// Validação comum do MSA (grupo e individual).
function validarMsa_(reg, exigeLicao) {
  const data = dataBR_(reg.data);
  const fases = fasesMsa_();
  const fd = txt_(reg.fase_de), fa = txt_(reg.fase_ate);
  if (fases.indexOf(fd) < 0 || fases.indexOf(fa) < 0) throw new Error('Escolha a fase inicial e a final.');
  if (fases.indexOf(fd) > fases.indexOf(fa)) throw new Error('A fase inicial não pode vir depois da final.');
  const p1 = inteiro_(reg.p1, 'Página inicial'), p2 = inteiro_(reg.p2, 'Página final');
  if (p1 > p2) throw new Error('A página inicial não pode ser maior que a final.');
  const l1v = txt_(reg.l1), l2v = txt_(reg.l2);
  if (exigeLicao && (!l1v || !l2v)) throw new Error('Informe a lição inicial e a final.');
  let l1 = '', l2 = '';
  if (l1v || l2v) {
    l1 = inteiro_(l1v, 'Lição inicial'); l2 = inteiro_(l2v, 'Lição final');
    if (l1 > l2) throw new Error('A lição inicial não pode ser maior que a final.');
  }
  const claves = (reg.claves || []).map(txt_).filter(function (c, i, v) { return v.indexOf(c) === i; });
  claves.forEach(function (c) { if (CLAVES_MSA.indexOf(c) < 0) throw new Error('Clave inválida: ' + c); });
  // Clave só vale (e é obrigatória) quando há lição; sem lição, nenhuma clave é guardada.
  if (l1 !== '' && !claves.length) throw new Error('Marque ao menos uma clave (obrigatória quando há lição).');
  if (l1 === '') claves.length = 0;
  const obs = String(reg.obs || '').replace(/\s+/g, ' ').trim();
  if (obs.length > 500) throw new Error('Observações: máximo de 500 caracteres.');
  return { data: data, fd: fd, fa: fa, p1: p1, p2: p2, l1: l1, l2: l2, claves: claves, obs: obs };
}

// Registro de MSA INDIVIDUAL: uma lição para um aluno só (no SAM: Alunos > Lançar lições), sem aula nem presença.
// reg: { id_registro?, id_membro, data, fase_de, fase_ate, p1, p2, l1?, l2?, claves[], obs }
function apiSalvarMsaInd(token, reg) {
  return responder_(function () {
    const email = sessao_(token).email;
    reg = reg || {};
    const idEdit = txt_(reg.id_registro);
    const V = validarMsa_(reg, true);
    const idMembro = txt_(reg.id_membro);
    const linha = visiveisMsa_(email).filter(function (o) { return o.id_membro === idMembro; })[0];
    if (!linha) throw new Error('Aluno sem acesso para este e-mail.');
    return comLock_(function () {
      const ctx = registrosAba_();
      const regs = lerRegistros_(ctx);
      let existente = null;
      if (idEdit) {
        existente = regs.filter(function (r) { return r.id_registro === idEdit; })[0];
        if (existente && !podeMexer_(email, existente)) throw new Error('Só quem lançou este registro (ou o encarregado de orquestra) pode alterá-lo.');
        if (!existente || existente.tipo !== 'msa_ind') throw new Error('Registro não encontrado (talvez já tenha sido excluído).');
        if (existente.status !== 'pendente' && existente.status !== 'erro') throw new Error('Este registro já foi enviado ao SAM e não pode mais ser alterado.');
      }
      const dup = regs.filter(function (r) {
        return r.tipo === 'msa_ind' && r.id_membro === idMembro && r.data_licao === V.data &&
          r.fase_de === V.fd && r.fase_ate === V.fa && r.pagina1 === String(V.p1) && r.pagina2 === String(V.p2) &&
          r.licao1 === String(V.l1) && r.licao2 === String(V.l2) && r.id_registro !== idEdit;
      })[0];
      if (dup) throw new Error('Já existe um registro idêntico a este (mesmo aluno, data, fases, páginas e lições).');
      const campos = {
        data_licao: V.data, id_material: '217', nome_material: 'MSA individual', pagina1: V.p1, pagina2: V.p2,
        licao1: V.l1, licao2: V.l2, observacoes: V.obs, ciclo: cicloDe_(V.data), status: 'pendente', retorno_sam: '', id_aula: '',
        tipo: 'msa_ind', fase_de: V.fd, fase_ate: V.fa, claves: V.claves.join(','), presentes: ''
      };
      if (existente) {
        regAtualizar_(ctx, idEdit, campos);
        if (existente.id_membro !== idMembro) presMsaPodar_(ctx, linha.congregacao, V.data, [existente.id_membro]);
        presMsaAdd_(ctx, existente.instrutor_email, linha.congregacao, V.data, [idMembro]);
        return { id: idEdit };
      }
      const id = 'R' + Utilities.formatDate(new Date(), SAMAPP.TZ, 'yyMMddHHmmss') + Math.floor(Math.random() * 90000 + 10000);
      regAnexar_(ctx, Object.assign({
        id_registro: id, criado_em: agora_(), criado_por: email, instrutor_email: email, congregacao: linha.congregacao,
        id_turma: linha.id_turma || '', nome_turma: linha.nome_turma || '', id_membro: idMembro, nome_aluno: linha.nome, enviado_em: ''
      }, campos));
      presMsaAdd_(ctx, email, linha.congregacao, V.data, [idMembro]);   // lição individual marca o aluno presente
      return { id: id };
    });
  });
}

// Registro de MSA: UMA aula em grupo (turma + data) para todos os presentes.
// reg: { id_registro?, congregacao, data, fase_de, fase_ate, p1, p2, l1?, l2?, claves[], obs }
// ---------- MSA: presença automática (a tela não tem mais "Presença MSA") ----------
// Cada aluno de uma aula de grupo ou de uma lição individual fica presente no MSA daquela data, por baixo dos panos.
function presMsaAdd_(ctx, email, cong, data, ids) {
  const regs = lerRegistros_(ctx);
  const ja = {};
  regs.forEach(function (r) {
    if (r.tipo === 'presenca_msa' && r.congregacao === cong && r.data_licao === data) String(r.presentes).split(',').filter(String).forEach(function (i) { ja[i] = true; });
  });
  const novos = (ids || []).filter(function (i) { return i && !ja[i]; });
  if (!novos.length) return;
  const meu = regs.filter(function (r) { return r.tipo === 'presenca_msa' && r.congregacao === cong && r.data_licao === data && r.instrutor_email === email && (r.status === 'pendente' || r.status === 'erro'); })[0];
  if (meu) {
    regAtualizar_(ctx, meu.id_registro, { presentes: String(meu.presentes).split(',').filter(String).concat(novos).join(','), status: 'pendente', retorno_sam: '' });
    return;
  }
  regAnexar_(ctx, {
    id_registro: 'R' + Utilities.formatDate(new Date(), SAMAPP.TZ, 'yyMMddHHmmss') + Math.floor(Math.random() * 90000 + 10000),
    criado_em: agora_(), criado_por: email, instrutor_email: email, congregacao: cong, data_licao: data, ciclo: cicloDe_(data),
    tipo: 'presenca_msa', presentes: novos.join(','), status: 'pendente', retorno_sam: '', enviado_em: ''
  });
}
// Depois de editar/excluir: tira da presença os candidatos que não estão mais em nenhuma aula de grupo nem lição individual (pendentes) da data.
function presMsaPodar_(ctx, cong, data, candidatos) {
  candidatos = (candidatos || []).filter(String);
  if (!candidatos.length) return;
  const regs = lerRegistros_(ctx);
  const cobre = {};
  let legado = false;
  regs.forEach(function (r) {
    if (r.congregacao !== cong || r.data_licao !== data) return;
    if (r.tipo === 'msa') { if (!r.presentes) legado = true; String(r.presentes).split(',').filter(String).forEach(function (i) { cobre[i] = true; }); }
    if (r.tipo === 'msa_ind') cobre[r.id_membro] = true;
  });
  if (legado) return;   // lição em grupo antiga (sem lista de alunos) vale para toda a presença: não mexe
  const tirar = candidatos.filter(function (i) { return !cobre[i]; });
  if (!tirar.length) return;
  const apagar = [];
  regs.forEach(function (r) {
    if (r.tipo !== 'presenca_msa' || r.congregacao !== cong || r.data_licao !== data || (r.status !== 'pendente' && r.status !== 'erro')) return;
    const l = String(r.presentes).split(',').filter(String), resto = l.filter(function (i) { return tirar.indexOf(i) < 0; });
    if (resto.length === l.length) return;
    if (!resto.length) apagar.push(r.id_registro); else regAtualizar_(ctx, r.id_registro, { presentes: resto.join(',') });
  });
  if (apagar.length) apagarRegistros_(ctx, apagar);
}

// Aula de grupo do MSA: os alunos escolhidos + conteúdo OPCIONAL (sem conteúdo = só presença).
function apiSalvarMsa(token, reg) {
  return responder_(function () {
    const email = sessao_(token).email;
    reg = reg || {};
    const idEdit = txt_(reg.id_registro);
    const cong = txt_(reg.congregacao);
    const linhas = visiveisMsa_(email).filter(function (o) { return o.congregacao === cong; });
    if (!linhas.length) throw new Error('Sem acesso ao MSA desta congregação.');
    const nomeDe = {}; linhas.forEach(function (o) { nomeDe[o.id_membro] = o.nome; });
    const alunos = [];
    (reg.alunos || []).forEach(function (i) { i = txt_(i); if (i && alunos.indexOf(i) < 0) alunos.push(i); });
    if (!alunos.length) throw new Error('Escolha pelo menos um aluno para esta aula de grupo.');
    alunos.forEach(function (i) { if (!(i in nomeDe)) throw new Error('Aluno sem acesso ou fora desta congregação.'); });
    const data = dataBR_(reg.data);
    const claves0 = (reg.claves || []).length;
    const semConteudo = !txt_(reg.fase_de) && !txt_(reg.fase_ate) && !txt_(reg.p1) && !txt_(reg.p2) && !txt_(reg.l1) && !txt_(reg.l2) && !claves0;
    const obs0 = String(reg.obs || '').replace(/\s+/g, ' ').trim();
    if (obs0.length > 500) throw new Error('Observações: máximo de 500 caracteres.');
    const V = semConteudo ? { data: data, fd: '', fa: '', p1: '', p2: '', l1: '', l2: '', claves: [], obs: obs0 } : validarMsa_(reg);

    return comLock_(function () {
      const ctx = registrosAba_();
      const regs = lerRegistros_(ctx);
      let existente = null;
      if (idEdit) {
        existente = regs.filter(function (r) { return r.id_registro === idEdit; })[0];
        if (existente && !podeMexer_(email, existente)) throw new Error('Só quem lançou este registro (ou o encarregado de orquestra) pode alterá-lo.');
        if (!existente || existente.tipo !== 'msa') throw new Error('Registro não encontrado (talvez já tenha sido excluído).');
        if (existente.status !== 'pendente' && existente.status !== 'erro') {
          throw new Error('Este registro já foi enviado ao SAM e não pode mais ser alterado.');
        }
      }
      // Sem registro duplicado: um aluno não pode ter, na mesma data, duas aulas de grupo com o MESMO conteúdo.
      if (!semConteudo) {
        regs.forEach(function (r) {
          if (r.tipo !== 'msa' || r.congregacao !== cong || r.data_licao !== data || r.id_registro === idEdit) return;
          if (!(r.fase_de === String(V.fd) && r.fase_ate === String(V.fa) && r.pagina1 === String(V.p1) && r.pagina2 === String(V.p2) &&
                r.licao1 === String(V.l1) && r.licao2 === String(V.l2) && r.claves === V.claves.join(','))) return;
          const deles = String(r.presentes).split(',').filter(String);
          const comum = alunos.filter(function (i) { return !deles.length || deles.indexOf(i) >= 0; });
          if (comum.length) {
            throw new Error((nomeDe[comum[0]] || 'Um aluno') + ' já tem esta lição em grupo em ' + data +
              (r.status === 'enviado' ? ' (já enviada ao SAM).' : '. Edite esse registro em "Envios Pendentes".'));
          }
        });
      }
      const antes = existente ? String(existente.presentes).split(',').filter(String) : [];
      const campos = {
        data_licao: data, id_material: '217', nome_material: 'MSA', pagina1: V.p1, pagina2: V.p2, licao1: V.l1, licao2: V.l2,
        observacoes: V.obs, ciclo: cicloDe_(data), status: 'pendente', retorno_sam: '', id_aula: '',
        tipo: 'msa', fase_de: V.fd, fase_ate: V.fa, claves: V.claves.join(','), presentes: alunos.join(','),
        nome_aluno: ''
      };
      let id = idEdit;
      if (existente) regAtualizar_(ctx, idEdit, campos);
      else {
        id = 'R' + Utilities.formatDate(new Date(), SAMAPP.TZ, 'yyMMddHHmmss') + Math.floor(Math.random() * 90000 + 10000);
        regAnexar_(ctx, Object.assign({
          id_registro: id, criado_em: agora_(), criado_por: email, instrutor_email: email, congregacao: cong,
          id_turma: '', nome_turma: '', id_membro: '', enviado_em: ''
        }, campos));
      }
      presMsaAdd_(ctx, existente ? existente.instrutor_email : email, cong, data, alunos);
      presMsaPodar_(ctx, cong, data, antes.filter(function (i) { return alunos.indexOf(i) < 0; }));
      return { id: id, semConteudo: semConteudo };
    });
  });
}

// Diagnóstico: mostra no log, para um e-mail, de qual linha de qual aba vem cada acesso.
// Troque o e-mail abaixo (se quiser) e execute. Não altera nada.
function DIAGNOSTICO_acesso() {
  const EMAIL = 'seu-email@exemplo.com';
  const em = EMAIL.trim().toLowerCase();
  Logger.log('Acessos de ' + em + ' (lidos agora da planilha):');
  const m = visiveis_(em), g = visiveisMsa_(em);
  const porLoc = {};
  m.forEach(function (o) { (porLoc[o.congregacao] = porLoc[o.congregacao] || { metodo: [], msa: [] }).metodo.push(o.nome); });
  g.forEach(function (o) { (porLoc[o.congregacao] = porLoc[o.congregacao] || { metodo: [], msa: [] }).msa.push(o.nome); });
  const locs = Object.keys(porLoc);
  if (!locs.length) Logger.log('  nenhum aluno liberado.');
  locs.forEach(function (l) {
    Logger.log('  ' + l + '\n    aba Alunos Método: ' + porLoc[l].metodo.length + ' aluno(s) ' + porLoc[l].metodo.join(', ') +
      '\n    aba Alunos MSA: ' + porLoc[l].msa.length + ' aluno(s) ' + porLoc[l].msa.join(', '));
  });
}

// Diagnóstico: rode no editor (troque o e-mail) para ver como o site enxerga essa pessoa.
// Mostra cargo, se é encarregado de orquestra e em quais congregações ela tem acesso.
function DIAGNOSTICO_papel() {
  const email = 'COLOQUE_O_EMAIL_AQUI';
  const u = usuarioPorEmail_(email);
  if (!u) { Logger.log('E-mail não encontrado na aba ID Usuários (colunas login_sam/acesso): ' + email); return; }
  Logger.log('Nome: ' + u.nome + ' | cargo: "' + u.cargo + '"');
  Logger.log('Encarregado de orquestra? ' + (ehEncarregadoOrq_(u) ? 'SIM' : 'NÃO (o cargo precisa conter ENCARREGAD e ORQUESTRA)'));
  Logger.log('Congregações com acesso (alunos Método): ' + JSON.stringify(visiveis_(email).map(function (l) { return l.congregacao; }).filter(function (c, i, a) { return a.indexOf(c) === i; })));
  Logger.log('Congregações com acesso (alunos MSA): ' + JSON.stringify(visiveisMsa_(email).map(function (o) { return o.congregacao; }).filter(function (c, i, a) { return a.indexOf(c) === i; })));
  Logger.log('Congregações em que é encarregado: ' + JSON.stringify(Object.keys(congsEncarregado_(email))));
}
