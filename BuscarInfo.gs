/**
 * BuscarInfo.gs — atualiza as abas "Alunos Método" e "Alunos MSA" a partir do SAM.
 *
 * O que faz (só leitura no SAM; nada é apagado nem lançado lá):
 *  1. Alunos:   POST /alunos/listagem, uma congregação por vez, só MÚSICOS (organistas ficam de fora).
 *  2. Turmas:   POST /turmas/listagem (ativas e inativas) das mesmas congregações.
 *  3. Matrículas: GET /matriculas/lista_alunos_matriculados_turma/{id} de cada turma (só matrículas "Ativo").
 *  4. Grava nas abas:
 *     - aluno já existente: atualiza nome, congregação, instrumento (só Método) e dados da turma;
 *       NUNCA mexe em acesso, id_material e nome_material já preenchidos;
 *     - aluno novo: entra com acesso vazio; id_material vazio no Método e 217 no MSA;
 *     - quem NÃO veio na busca é removido da aba (saiu da turma/igreja). A remoção só acontece se a busca estiver completa:
 *       se alguma congregação voltar sem nenhum músico, nada é removido e o Log avisa.
 *
 * Funções para rodar:
 *   BUSCA_testarSemGravar()      -> busca tudo e mostra no Log o que seria gravado (não altera a planilha)
 *   BUSCA_atualizarAlunosETurmas() -> busca e grava
 *
 * Login do SAM usado na busca (provisório, até você definir o definitivo): Propriedades do script
 * BUSCA_LOGIN e BUSCA_SENHA (Configurações do projeto > Propriedades do script).
 */

const BUSCA = {
  CONGREGACOES: [
    'PENHA - GOVERNADOR VALADARES',
    'SANTA RITA I - GOVERNADOR VALADARES',
    'ILHA DOS ARAÚJOS - GOVERNADOR VALADARES',
    'CENTRAL - SÃO PAULO - GOVERNADOR VALADARES',
    'JARDIM PÉROLA - GOVERNADOR VALADARES',
    'DISTRITO BAGUARI - GOVERNADOR VALADARES',
    'CENTRAL - CENTRO - SOBRALIA',
    'CENTRAL - SÃO PAULO - MARILAC'
  ],
  CURSO_MSA: 'TEORIA MUSICAL',
  ID_MATERIAL_MSA: '217',
  TIPO_ALUNO: 'MUSICO',
  PAGINA: 100,
  LIMITE_MS: 5 * 60 * 1000
};

// ---------- utilidades ----------

function buscaNorm_(s) {
  return String(s == null ? '' : s).normalize('NFD').replace(/[̀-ͯ]/g, '').toUpperCase().replace(/\s+/g, ' ').trim();
}

// "PENHA - GOVERNADOR VALADARES <span ...> | ... BR-MG-..." -> "PENHA - GOVERNADOR VALADARES"
function buscaCongregacaoDaCelula_(html) {
  return buscaNorm_(String(html == null ? '' : html).split('<')[0]);
}

function loginBusca_() {
  const p = PropertiesService.getScriptProperties();
  const login = p.getProperty('BUSCA_LOGIN'), senha = p.getProperty('BUSCA_SENHA');
  if (!login || !senha) throw new Error('Defina BUSCA_LOGIN e BUSCA_SENHA nas Propriedades do script (login do SAM usado na busca).');
  return loginSamUsuario_(login, senha);
}

// Corpo do DataTables, igual ao que o navegador manda. flags: 'p' pesquisável/ordenável, 'n' não pesquisável, 'o' pesquisável sem ordenar.
function buscaDtPayload_(flags, start, busca, extra) {
  const p = [];
  p.push('draw=' + (1 + Math.floor(start / BUSCA.PAGINA)));
  flags.forEach(function (f, i) {
    const searchable = f !== 'n', orderable = f === 'p';
    p.push('columns%5B' + i + '%5D%5Bdata%5D=' + i, 'columns%5B' + i + '%5D%5Bname%5D=',
      'columns%5B' + i + '%5D%5Bsearchable%5D=' + searchable, 'columns%5B' + i + '%5D%5Borderable%5D=' + orderable,
      'columns%5B' + i + '%5D%5Bsearch%5D%5Bvalue%5D=', 'columns%5B' + i + '%5D%5Bsearch%5D%5Bregex%5D=false');
  });
  p.push('order%5B0%5D%5Bcolumn%5D=' + (extra && extra.ordem != null ? extra.ordem : 0), 'order%5B0%5D%5Bdir%5D=asc',
    'start=' + start, 'length=' + BUSCA.PAGINA,
    'search%5Bvalue%5D=' + encodeURIComponent(busca).replace(/%20/g, '+'), 'search%5Bregex%5D=false');
  if (extra && extra.status != null) p.push('status=' + extra.status);
  return p.join('&');
}

// Lê todas as páginas de uma listagem do DataTables.
function buscaListagem_(cookie, caminho, flags, busca, extra) {
  const todas = [];
  let start = 0, total = null;
  do {
    const r = samReq_(cookie, 'post', caminho, buscaDtPayload_(flags, start, busca, extra), 'application/x-www-form-urlencoded; charset=UTF-8');
    let j;
    try { j = JSON.parse(r.texto); } catch (e) {
      throw new Error('O SAM não devolveu JSON em ' + caminho + ' (código ' + r.codigo + '). Sessão expirada ou login inválido?');
    }
    const linhas = j.data || [];
    total = Number(j.recordsFiltered || 0);
    linhas.forEach(function (l) { todas.push(l); });
    start += BUSCA.PAGINA;
    if (!linhas.length) break;
  } while (start < total);
  return todas;
}

// ---------- 1. alunos ----------

// Devolve [{id, nome, congregacao, instrumento}] de músicos da congregação.
function buscaAlunos_(cookie, congregacao) {
  const alvo = buscaNorm_(congregacao);
  const linhas = buscaListagem_(cookie, '/alunos/listagem', ['n', 'p', 'p', 'p', 'p', 'p', 'o'], congregacao);
  const out = [], visto = {};
  linhas.forEach(function (l) {
    if (buscaCongregacaoDaCelula_(l[2]) !== alvo) return;          // a busca é por texto: confere a congregação exata
    if (buscaNorm_(l[3]) !== BUSCA.TIPO_ALUNO) return;               // só músicos
    const id = String(l[0]).trim();
    if (!id || visto[id]) return;
    visto[id] = 1;
    out.push({ id: id, nome: txtLimpo_(l[1]), congregacao: congregacao, instrumento: txtLimpo_(l[4]) });
  });
  return out;
}

// ---------- 2. turmas ----------

// Devolve [{id, congregacao, curso, nome, inicio, termino, horario, ativa, tipo}]
function buscaTurmas_(cookie, congregacao) {
  const alvo = buscaNorm_(congregacao);
  const mapa = {};
  // status=1: ativas; status=0: inativas. Uma turma que apareça nas duas conta como ativa.
  [0, 1].forEach(function (status) {
    const linhas = buscaListagem_(cookie, '/turmas/listagem', ['n', 'p', 'p', 'p', 'p', 'p', 'p', 'p', 'p', 'o'], congregacao, { ordem: 1, status: status });
    linhas.forEach(function (l) {
      if (buscaNorm_(l[1]) !== alvo) return;
      const id = String(l[0]).trim();
      if (!id) return;
      const t = mapa[id] || (mapa[id] = {
        id: id, congregacao: congregacao, curso: txtLimpo_(l[2]), nome: txtLimpo_(l[3]),
        inicio: String(l[5] || ''), termino: String(l[6] || ''), horario: txtLimpo_(l[7]), ativa: false
      });
      if (status === 1) t.ativa = true;
    });
  });
  return Object.keys(mapa).map(function (k) {
    const t = mapa[k];
    t.tipo = buscaNorm_(t.curso) === BUSCA.CURSO_MSA ? 'msa' : 'metodo';
    return t;
  });
}

// ---------- 3. matrículas ----------

// Devolve [{nome, congregacao, instrumento}] só das matrículas ativas.
function buscaMatriculas_(cookie, idTurma) {
  const r = samReq_(cookie, 'get', '/matriculas/lista_alunos_matriculados_turma/' + idTurma);
  if (r.codigo !== 200) throw new Error('Matrículas da turma ' + idTurma + ': código ' + r.codigo + ' (sessão expirada?).');
  const corpo = (r.texto.split(/<tbody[^>]*>/i)[1] || '').split(/<\/tbody>/i)[0];
  const out = [];
  (corpo.match(/<tr[\s\S]*?<\/tr>/gi) || []).forEach(function (tr) {
    const tds = (tr.match(/<td[\s\S]*?<\/td>/gi) || []).map(function (td) { return txtLimpo_(td); });
    if (tds.length < 4) return;
    if (buscaNorm_(tds[3]) !== 'ATIVO') return;
    out.push({ nome: tds[0], congregacao: tds[1], instrumento: tds[2] });
  });
  return out;
}

// ---------- 4. juntar ----------

function buscaDataNum_(br) { return typeof dataNum_ === 'function' ? dataNum_(br) : 0; }

// Entre as turmas candidatas: ativa primeiro; depois a de término mais recente; depois a de início mais recente.
function buscaMelhorTurma_(lista) {
  return lista.slice().sort(function (a, b) {
    if (a.ativa !== b.ativa) return a.ativa ? -1 : 1;
    const dt = buscaDataNum_(b.termino) - buscaDataNum_(a.termino);
    if (dt) return dt;
    const di = buscaDataNum_(b.inicio) - buscaDataNum_(a.inicio);
    if (di) return di;
    return Number(b.id) - Number(a.id);
  })[0];
}

// Devolve { alunos: [...], turmasTotal, avisos: [...] } onde cada aluno traz .metodo e .msa (turma escolhida ou null).
function buscaTudo_(cookie, inicio, limiteMs) {
  const avisos = [];
  let alunos = [], turmas = [];
  BUSCA.CONGREGACOES.forEach(function (cong) {
    if (Date.now() - inicio > limiteMs) throw new Error('Tempo esgotado na busca (limite de 5 min). Nada foi gravado; rode de novo.');
    alunos = alunos.concat(buscaAlunos_(cookie, cong));
    turmas = turmas.concat(buscaTurmas_(cookie, cong));
  });
  // índice nome+congregação -> alunos
  const porChave = {};
  alunos.forEach(function (a) {
    a.turmas = { metodo: [], msa: [] };
    const k = buscaNorm_(a.nome) + '|' + buscaNorm_(a.congregacao);
    (porChave[k] = porChave[k] || []).push(a);
  });
  const minhas = {};
  BUSCA.CONGREGACOES.forEach(function (c) { minhas[buscaNorm_(c)] = true; });
  const externos = {};                                              // nome|congregação de origem -> {m, turmas}
  turmas.forEach(function (t) {
    if (Date.now() - inicio > limiteMs) throw new Error('Tempo esgotado na busca (limite de 5 min). Nada foi gravado; rode de novo.');
    buscaMatriculas_(cookie, t.id).forEach(function (m) {
      const k = buscaNorm_(m.nome) + '|' + buscaNorm_(m.congregacao);
      let cand = porChave[k] || [];
      if (!cand.length) {                                          // organista das minhas igrejas: ignora; de outra igreja: aluno de fora
        if (!minhas[buscaNorm_(m.congregacao)] && t.ativa) {
          const e = externos[k] || (externos[k] = { m: m, turmas: [] });
          e.turmas.push(t);
        }
        return;
      }
      if (cand.length > 1) {                                       // homônimos: desempata pelo instrumento
        const mesmos = cand.filter(function (a) { return buscaNorm_(a.instrumento) === buscaNorm_(m.instrumento); });
        if (mesmos.length === 1) cand = mesmos;
        else { avisos.push('Homônimos sem desempate: ' + m.nome + ' (' + m.congregacao + ') na turma ' + t.id + ' — ignorado.'); return; }
      }
      cand[0].turmas[t.tipo].push(t);
    });
  });
  // alunos de outras igrejas que estudam em turma ativa das minhas igrejas: acha o id pelo nome (e confere a igreja de origem)
  Object.keys(externos).forEach(function (k) {
    if (Date.now() - inicio > limiteMs) throw new Error('Tempo esgotado na busca (limite de 5 min). Nada foi gravado; rode de novo.');
    const e = externos[k], m = e.m;
    const achados = buscaListagem_(cookie, '/alunos/listagem', ['n', 'p', 'p', 'p', 'p', 'p', 'o'], m.nome).filter(function (l) {
      return buscaNorm_(txtLimpo_(l[1])) === buscaNorm_(m.nome) && buscaCongregacaoDaCelula_(l[2]) === buscaNorm_(m.congregacao) && buscaNorm_(l[3]) === BUSCA.TIPO_ALUNO;
    });
    let a = achados;
    if (a.length > 1) a = achados.filter(function (l) { return buscaNorm_(l[4]) === buscaNorm_(m.instrumento); });
    if (a.length !== 1) { avisos.push('Aluno de fora sem id seguro: ' + m.nome + ' (' + m.congregacao + ') — ' + (achados.length ? 'homônimos sem desempate' : 'não achei como músico') + '; ignorado.'); return; }
    const aluno = { id: String(a[0][0]).trim(), nome: txtLimpo_(a[0][1]), congregacao: m.congregacao, instrumento: txtLimpo_(a[0][4]), externo: true, turmas: { metodo: [], msa: [] } };
    e.turmas.forEach(function (t) { aluno.turmas[t.tipo].push(t); });
    alunos.push(aluno);
  });
  alunos.forEach(function (a) {
    a.metodo = a.turmas.metodo.length ? buscaMelhorTurma_(a.turmas.metodo) : null;
    a.msa = a.turmas.msa.length ? buscaMelhorTurma_(a.turmas.msa) : null;
  });
  return { alunos: alunos, turmasTotal: turmas.length, avisos: avisos };
}

// ---------- 5. gravar na planilha ----------

// Atualiza (ou acrescenta) as linhas de uma aba. cfg: { nomeAba, comInstrumento, idMaterialNovo, turmaDe(aluno) }.
// Devolve { atualizados, novos }.
function buscaGravarAba_(alunos, cfg, gravar, remover) {
  const aba = aba_(planilha_(), cfg.nomeAba);
  if (!aba) throw new Error('Não achei a aba "' + cfg.nomeAba + '".');
  const dados = aba.getDataRange().getValues();
  if (!dados.length) throw new Error('A aba "' + cfg.nomeAba + '" está sem cabeçalho.');
  const cab = dados[0].map(normKey_);
  function col(n) { return cab.indexOf(n); }
  ['id_membro', 'nome', 'congregacao', 'id_turma', 'curso', 'nome_turma', 'horario'].forEach(function (n) {
    if (col(n) < 0) throw new Error('Falta a coluna "' + n + '" na aba "' + cfg.nomeAba + '".');
  });
  if (cfg.comInstrumento && col('instrumento') < 0) { cab.push('instrumento'); dados[0].push('instrumento'); }
  const iId = col('id_membro'), iMat = col('id_material');

  // índice id -> linhas; linha sem id (célula mesclada) herda o aluno da linha de cima se o nome for o mesmo
  const linhasDo = {};
  let idAtual = '', nomeAtual = '';
  for (let i = 1; i < dados.length; i++) {
    const l = dados[i];
    let id = String(l[iId] === undefined ? '' : l[iId]).trim();
    const nome = String(l[col('nome')] || '').trim();
    if (!id && !nome) continue;
    if (!id && nome === nomeAtual) id = idAtual;
    if (id) { idAtual = id; nomeAtual = nome; (linhasDo[id] = linhasDo[id] || []).push(i); }
  }
  function ajustar(l) { while (l.length < cab.length) l.push(''); }
  let atualizados = 0, novos = 0, removidos = 0;

  // aluno de fora (de outra igreja) só entra na aba em que tem turma ativa e fica com a congregação da turma
  alunos = alunos.filter(function (a) { const t = cfg.turmaDe(a); return !a.externo || (t && t.ativa); });
  alunos.forEach(function (a) {
    const t = cfg.turmaDe(a);
    const vals = {
      nome: a.nome, congregacao: a.externo ? t.congregacao : a.congregacao,
      id_turma: t ? t.id : '', curso: t ? t.curso : '', nome_turma: t ? t.nome : '', horario: t ? t.horario : ''
    };
    if (cfg.comInstrumento) vals.instrumento = a.instrumento;
    const existentes = linhasDo[a.id];
    if (existentes) {
      existentes.forEach(function (i) {
        ajustar(dados[i]);
        Object.keys(vals).forEach(function (k) {
          // linha de continuação (outro método do mesmo aluno) mantém nome/congregação em branco, como estava
          if ((k === 'nome' || k === 'congregacao') && String(dados[i][col(k)] || '').trim() === '' && i !== existentes[0]) return;
          dados[i][col(k)] = vals[k];
        });
        if (cfg.idMaterialNovo && iMat >= 0 && String(dados[i][iMat]).trim() === '') dados[i][iMat] = cfg.idMaterialNovo;
      });
      atualizados++;
    } else {
      const nl = new Array(cab.length).fill('');
      nl[iId] = Number(a.id);
      Object.keys(vals).forEach(function (k) { nl[col(k)] = vals[k]; });
      if (cfg.idMaterialNovo && iMat >= 0) nl[iMat] = cfg.idMaterialNovo;
      dados.push(nl);
      novos++;
    }
  });
  // quem está na planilha e não veio na busca sai (linhas de continuação seguem o aluno de cima)
  const nomesRemovidos = [];
  if (remover) {
    const vieram = {};
    alunos.forEach(function (a) { vieram[a.id] = true; });
    const manter = [dados[0]];
    let idLinha = '', nomeLinha = '', descartando = false;
    for (let i = 1; i < dados.length; i++) {
      const l = dados[i];
      const id = String(l[iId] === undefined ? '' : l[iId]).trim(), nome = String(l[col('nome')] || '').trim();
      if (!id && !nome) { continue; }                                   // linha vazia no meio: descarta
      if (id) { idLinha = id; nomeLinha = nome; descartando = !vieram[id]; if (descartando) { removidos++; nomesRemovidos.push(nome || id); } }
      else if (nome !== nomeLinha) { idLinha = ''; descartando = false; }
      if (!descartando) manter.push(l);
    }
    if (removidos) { dados.length = 0; manter.forEach(function (l) { dados.push(l); }); }
  }
  if (gravar) {
    const antes = aba.getLastRow();
    dados.forEach(ajustar);
    aba.getRange(1, 1, dados.length, cab.length).setValues(dados);
    if (antes > dados.length) aba.getRange(dados.length + 1, 1, antes - dados.length, cab.length).clearContent();
  }
  return { atualizados: atualizados, novos: novos, removidos: removidos, nomesRemovidos: nomesRemovidos };
}

// ---------- entradas ----------

function buscaExecutar_(gravar) {
  const inicio = Date.now();
  const cookie = loginBusca_();
  const r = buscaTudo_(cookie, inicio, BUSCA.LIMITE_MS);
  Logger.log('Músicos encontrados: ' + r.alunos.length + ' | turmas lidas: ' + r.turmasTotal);
  BUSCA.CONGREGACOES.forEach(function (c) {
    const lista = r.alunos.filter(function (a) { return a.congregacao === c; });
    Logger.log('  ' + c + ': ' + lista.length + ' músicos | ' + lista.filter(function (a) { return a.metodo; }).length + ' em turma de método | ' +
      lista.filter(function (a) { return a.msa; }).length + ' em turma MSA');
  });
  const ext = r.alunos.filter(function (a) { return a.externo; });
  if (ext.length) Logger.log('  Alunos de outras igrejas em turmas ativas: ' + ext.length + ' (' + ext.map(function (a) { return a.nome + ' / ' + a.congregacao; }).join('; ') + ')');
  r.avisos.forEach(function (a) { Logger.log('⚠ ' + a); });
  // a remoção só vale se TODAS as congregações trouxeram músicos (busca completa)
  const vazias = BUSCA.CONGREGACOES.filter(function (c) { return !r.alunos.some(function (a) { return a.congregacao === c; }); });
  const remover = !vazias.length;
  if (!remover) Logger.log('⚠ Remoção DESLIGADA: sem músicos em ' + vazias.join(', ') + ' (busca incompleta?). Nada será removido.');
  const met = buscaGravarAba_(r.alunos, { nomeAba: SAMAPP.ABA_ALUNOS, comInstrumento: true, idMaterialNovo: '', turmaDe: function (a) { return a.metodo; } }, gravar, remover);
  const msa = buscaGravarAba_(r.alunos, { nomeAba: SAMAPP.ABA_ALUNOS_MSA, comInstrumento: false, idMaterialNovo: BUSCA.ID_MATERIAL_MSA, turmaDe: function (a) { return a.msa; } }, gravar, remover);
  Logger.log((gravar ? 'GRAVADO' : 'SIMULAÇÃO (nada gravado)') + ' | Alunos Método: ' + met.atualizados + ' atualizados, ' + met.novos + ' novos, ' + met.removidos + ' ' + (gravar ? 'removidos' : 'a remover') +
    ' | Alunos MSA: ' + msa.atualizados + ' atualizados, ' + msa.novos + ' novos, ' + msa.removidos + ' ' + (gravar ? 'removidos' : 'a remover'));
  if (met.nomesRemovidos.length) Logger.log('  Saem do Método: ' + met.nomesRemovidos.join(', '));
  if (msa.nomesRemovidos.length) Logger.log('  Saem do MSA: ' + msa.nomesRemovidos.join(', '));
  return { alunos: r.alunos, avisos: r.avisos, metodo: met, msa: msa };
}

function BUSCA_testarSemGravar() { return buscaExecutar_(false); }
function BUSCA_atualizarAlunosETurmas() { return buscaExecutar_(true); }

// =====================================================================
// USUÁRIOS (aba "Usuários"): encarregados e instrutores das mesmas congregações
//   1. POST /usuarios/listagem  -> nome, e-mail e categoria (só ENCARREGADOS e INSTRUTORES)
//   2. POST /grp_musical/listagem (busca pelo nome) -> id do instrutor (primeira coluna)
//   Grava: nome, login_sam (e-mail), cargo (categoria) e id_instrutor.
//   Nunca mexe em senha_sam; login_sam é atualizado com o e-mail do SAM; quem não veio na busca fica como está.
//   BUSCA_testarUsuariosSemGravar()  -> só mostra no Log
//   BUSCA_atualizarUsuarios()        -> grava
// =====================================================================

function buscaCargoValido_(cat) {
  const c = buscaNorm_(cat);
  return c.indexOf('ENCARREGAD') >= 0 || c.indexOf('INSTRUTOR') >= 0;
}

// [{nome, email, cargo, congregacao}] de uma congregação, já filtrado por categoria
function buscaUsuarios_(cookie, congregacao) {
  const alvo = buscaNorm_(congregacao);
  const linhas = buscaListagem_(cookie, '/usuarios/listagem', ['n', 'o', 'p', 'p', 'p', 'p', 'o'], congregacao);
  const out = [];
  linhas.forEach(function (l) {
    if (buscaNorm_(l[3]) !== alvo) return;
    if (!buscaCargoValido_(l[5])) return;
    out.push({ nome: txtLimpo_(l[1]), email: String(l[2] || '').trim().toLowerCase(), cargo: txtLimpo_(l[5]), congregacao: congregacao });
  });
  return out;
}

// id do instrutor: busca pelo nome em /grp_musical/listagem; confere o nome exato (e prefere a mesma congregação)
function buscaIdInstrutor_(cookie, nome, congregacao, avisos) {
  const linhas = buscaListagem_(cookie, '/grp_musical/listagem', ['n', 'p', 'p', 'p', 'p', 'p', 'p'], nome);
  const alvo = buscaNorm_(nome);
  let cand = linhas.filter(function (l) { return buscaNorm_(l[1]) === alvo; });
  if (!cand.length) { avisos.push('Sem id de instrutor para ' + nome + ' (não apareceu em grp_musical).'); return ''; }
  if (cand.length > 1) {
    const mesma = cand.filter(function (l) { return buscaNorm_(l[2]) === buscaNorm_(congregacao); });
    if (mesma.length) cand = mesma;
  }
  const ids = {};
  cand.forEach(function (l) { ids[String(l[0]).trim()] = 1; });
  const lista = Object.keys(ids);
  if (lista.length > 1) { avisos.push('Mais de um id para ' + nome + ' (' + lista.join(', ') + ') — deixado em branco.'); return ''; }
  return lista[0];
}

function buscaUsuariosTudo_(cookie, inicio, limiteMs) {
  const avisos = [], porChave = {};
  BUSCA.CONGREGACOES.forEach(function (cong) {
    if (Date.now() - inicio > limiteMs) throw new Error('Tempo esgotado na busca (limite de 5 min). Nada foi gravado; rode de novo.');
    buscaUsuarios_(cookie, cong).forEach(function (u) {
      const k = u.email || buscaNorm_(u.nome);                    // a mesma pessoa pode aparecer em várias congregações
      if (!porChave[k]) porChave[k] = u;
      else if (porChave[k].cargo.indexOf(u.cargo) < 0) porChave[k].cargo += ' / ' + u.cargo;
    });
  });
  const lista = Object.keys(porChave).map(function (k) { return porChave[k]; });
  lista.forEach(function (u) {
    if (Date.now() - inicio > limiteMs) throw new Error('Tempo esgotado na busca (limite de 5 min). Nada foi gravado; rode de novo.');
    u.id_instrutor = buscaIdInstrutor_(cookie, u.nome, u.congregacao, avisos);
  });
  return { usuarios: lista, avisos: avisos };
}

function buscaGravarUsuarios_(usuarios, gravar) {
  const aba = aba_(planilha_(), SAMAPP.ABA_USUARIOS);
  if (!aba) throw new Error('Não achei a aba "' + SAMAPP.ABA_USUARIOS + '".');
  const dados = aba.getDataRange().getValues();
  if (!dados.length) throw new Error('A aba "Usuários" está sem cabeçalho.');
  const cab = dados[0].map(normKey_);
  ['nome', 'login_sam', 'id_instrutor'].forEach(function (n) { if (cab.indexOf(n) < 0) throw new Error('Falta a coluna "' + n + '" na aba Usuários.'); });
  if (cab.indexOf('cargo') < 0) { cab.push('cargo'); dados[0].push('cargo'); }
  function col(n) { return cab.indexOf(n); }
  function ajustar(l) { while (l.length < cab.length) l.push(''); }
  let atualizados = 0, novos = 0;
  usuarios.forEach(function (u) {
    let i = -1;
    for (let r = 1; r < dados.length && i < 0; r++) {
      if (buscaNorm_(dados[r][col('nome')]) === buscaNorm_(u.nome) ||
          (u.email && String(dados[r][col('login_sam')] || '').trim().toLowerCase() === u.email)) i = r;
    }
    if (i >= 0) {
      ajustar(dados[i]);
      dados[i][col('cargo')] = u.cargo;
      if (u.id_instrutor) dados[i][col('id_instrutor')] = Number(u.id_instrutor);
      if (u.email) dados[i][col('login_sam')] = u.email;   // o e-mail do SAM é o login; sem e-mail no SAM, mantém o que está
      atualizados++;
    } else {
      const nl = new Array(cab.length).fill('');
      nl[col('nome')] = u.nome; nl[col('login_sam')] = u.email; nl[col('cargo')] = u.cargo;
      if (u.id_instrutor) nl[col('id_instrutor')] = Number(u.id_instrutor);
      dados.push(nl);
      novos++;
    }
  });
  if (gravar) {
    dados.forEach(ajustar);
    aba.getRange(1, 1, dados.length, cab.length).setValues(dados);
  }
  return { atualizados: atualizados, novos: novos };
}

function buscaUsuariosExecutar_(gravar) {
  const inicio = Date.now();
  const cookie = loginBusca_();
  const r = buscaUsuariosTudo_(cookie, inicio, BUSCA.LIMITE_MS);
  Logger.log('Encarregados e instrutores encontrados: ' + r.usuarios.length);
  r.usuarios.forEach(function (u) { Logger.log('  ' + u.nome + ' | ' + (u.email || '(sem e-mail)') + ' | ' + u.cargo + ' | id_instrutor ' + (u.id_instrutor || '—')); });
  r.avisos.forEach(function (a) { Logger.log('⚠ ' + a); });
  const g = buscaGravarUsuarios_(r.usuarios, gravar);
  Logger.log((gravar ? 'GRAVADO' : 'SIMULAÇÃO (nada gravado)') + ' | Usuários: ' + g.atualizados + ' atualizados, ' + g.novos + ' novos');
  return { usuarios: r.usuarios, avisos: r.avisos, gravacao: g };
}

function BUSCA_testarUsuariosSemGravar() { return buscaUsuariosExecutar_(false); }
function BUSCA_atualizarUsuarios() { return buscaUsuariosExecutar_(true); }

// ---------- chamada pelo botão "Atualizar" do site ----------
// Busca no SAM os músicos/turmas (como BUSCA_atualizarAlunosETurmas) e os usuários (como BUSCA_atualizarUsuarios) e grava na planilha. Demora (1 a 3 min):
// por isso o site recarrega os dados primeiro e só depois chama esta função.
function apiSincronizarAlunos(token) {
  return responder_(function () {
    sessao_(token);
    const cache = CacheService.getScriptCache();
    if (cache.get('busca_rodando')) return { ocupado: true };
    cache.put('busca_rodando', '1', 330);
    try {
      const t0 = Date.now();
      const r = buscaExecutar_(true);
      const out = {
        novos: r.metodo.novos + r.msa.novos, removidos: r.metodo.removidos + r.msa.removidos,
        atualizados: r.metodo.atualizados + r.msa.atualizados, avisos: r.avisos.length
      };
      // depois dos alunos, atualiza também a aba de usuários (encarregados e instrutores) com o tempo que sobrar
      try {
        const sobra = 320000 - (Date.now() - t0);
        if (sobra < 30000) throw new Error('sem tempo sobrando nesta execução');
        const u = buscaUsuariosTudo_(loginBusca_(), Date.now(), sobra - 20000);
        const g = buscaGravarUsuarios_(u.usuarios, true);
        out.usuarios = { novos: g.novos, atualizados: g.atualizados };
        out.avisos += u.avisos.length;
      } catch (e) { out.usuariosErro = String(e && e.message || e); }
      return out;
    } finally { cache.remove('busca_rodando'); }
  });
}
