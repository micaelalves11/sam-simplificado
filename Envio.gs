// ============================================================
// Envio.gs — envia os registros pendentes ao SAM
// Usa só as funções de WebApp.gs (não depende do Código.gs nem do Lancamento.gs).
//
// Para cada instrutor -> cada grupo (turma + data):
//   1) abre a aula (ou reaproveita a do dia)  2) marca a presença (quem foi marcado presente + quem passou lição)
//   3) lança a lição de cada aluno, uma a uma.
// Aluno SEM turma: a lição vai direto, como individual (id_aula=0), sem aula nem presença.
// ============================================================

const ENVIO = { LIMITE_MS: 4.5 * 60 * 1000 };
// registros que NÃO são lição de método
const TIPOS_ESPECIAIS = ['msa', 'msa_ind', 'hino', 'escala', 'prova', 'presenca', 'presenca_msa'];

// ---------- peças do SAM (autossuficientes: não dependem de outros arquivos) ----------

function baseSam_() { return (typeof BASE !== 'undefined') ? BASE : SAMAPP.BASE; }

function txtLimpo_(s) {
  return String(s == null ? '' : s).replace(/<[^>]*>/g, ' ').replace(/&nbsp;/g, ' ').replace(/\s+/g, ' ').trim();
}

function samReq_(cookie, metodo, caminho, payload, contentType) {
  const opcoes = {
    method: metodo, followRedirects: false, muteHttpExceptions: true,
    headers: { Cookie: cookie, Referer: baseSam_() + '/painel', 'X-Requested-With': 'XMLHttpRequest' }
  };
  if (payload) opcoes.payload = payload;
  if (contentType) opcoes.contentType = contentType;
  const r = UrlFetchApp.fetch(baseSam_() + caminho, opcoes);
  return { codigo: r.getResponseCode(), texto: r.getContentText() };
}

function abrirAulaSam_(cookie, idTurma, idInstrutor, dataBR) {
  const r = samReq_(cookie, 'post', '/aulas/abrir_aula',
    { id_turma: idTurma, id_instrutor: idInstrutor, dt_abertura: dataBR });
  const m = r.texto.match(/aulas\/frequencia\/(\d+)\//);
  if (!m) {
    throw new Error('Não achei o id da aula (código ' + r.codigo + '). Início da resposta: ' +
      r.texto.substring(0, 600));
  }
  const alunos = [];
  const re = /name="item\[\]" value="(\d+)"[\s\S]*?<\/td>\s*<td>([^<]*)<\/td>\s*<td>([^<]*)<\/td>\s*<td>([^<]*)<\/td>/g;
  let a;
  while ((a = re.exec(r.texto)) !== null) {
    alunos.push({ id: a[1], nome: txtLimpo_(a[2]), cong: txtLimpo_(a[3]), instrumento: txtLimpo_(a[4]) });
  }
  return { idAula: m[1], alunos: alunos };
}

function marcarPresencaSam_(cookie, idAula, idsAlunos) {
  const token = Utilities.base64Encode('0,' + idsAlunos.join(','));
  const r = samReq_(cookie, 'get', '/aulas/frequencia/' + idAula + '/' + token);
  if (r.texto.indexOf('Presença cadastrada com sucesso') === -1) {
    throw new Error('Presença não confirmada (código ' + r.codigo + '): ' + r.texto.substring(0, 400));
  }
}

function lancarLicaoSam_(cookie, l) {
  const pres = samReq_(cookie, 'get', '/aulas/aluno_esta_presente/' + l.idAluno + '/' + l.idAula);
  if (pres.texto.trim() === '0' || pres.texto.trim() === '') {
    throw new Error('Aluno ' + l.idAluno + ' sem presença na aula ' + l.idAula + '.');
  }
  // Abre o formulário como o navegador faz. Se a lição já existe para este aluno
  // nesta aula, o formulário aponta para "atualizar" e traz o id da lição.
  const form = samReq_(cookie, 'get', '/licoes/adicionar_licoes_notas/' + l.idAluno + '/' + l.idAula);
  const info = lerFormMetodo_(form.texto);
  const r = samReq_(cookie, 'post', info.caminho, {
    id_membro: l.idAluno, id_aula: l.idAula, id: info.idLicao, dt_licao: l.data,
    id_material: l.idMaterial, pagina1: l.pagina1, pagina2: l.pagina2,
    licao1: l.licao1, licao2: l.licao2, observacoes: l.observacoes || '',
    id_instrutor: l.idInstrutor
  });
  return {
    ok: /sucesso/i.test(r.texto),
    modo: info.idLicao ? 'ATUALIZOU a lição ' + info.idLicao : 'CRIOU uma lição nova',
    codigo: r.codigo,
    resposta: txtLimpo_(r.texto).substring(0, 300)
  };
}

function lerFormMetodo_(html) {
  const i = html.indexOf('id="formMetodo"');
  if (i === -1) throw new Error('Não achei o formulário do método na tela da lição.');
  const ini = html.lastIndexOf('<form', i);
  const tag = html.substring(ini, html.indexOf('>', i) + 1);
  const action = (tag.match(/action="([^"]+)"/) || [])[1];
  if (!action) throw new Error('O formulário do método não tem action: ' + tag.substring(0, 300));
  const fim = html.indexOf('</form>', i);
  const corpo = html.substring(i, fim === -1 ? html.length : fim);
  const idm = corpo.match(/name="id"\s+value="(\d*)"/);
  return { caminho: action.replace(baseSam_(), ''), idLicao: idm ? idm[1] : '' };
}


// Login no SAM com o login/senha de UM usuário (aba Usuários).
function loginSamUsuario_(login, senha) {
  const jar = {};
  function guardar(resp) {
    const h = resp.getAllHeaders();
    let sc = h['Set-Cookie'] || h['set-cookie'] || [];
    if (!Array.isArray(sc)) sc = [sc];
    sc.forEach(function (linha) {
      String(linha).split(/,(?=\s*[A-Za-z0-9_\-\.]+=)/).forEach(function (c) {
        const par = c.split(';')[0].trim();
        const i = par.indexOf('=');
        if (i > 0) jar[par.substring(0, i)] = par.substring(i + 1);
      });
    });
  }
  function cookie() { return Object.keys(jar).map(function (k) { return k + '=' + jar[k]; }).join('; '); }

  guardar(UrlFetchApp.fetch(baseSam_() + '/', { followRedirects: false, muteHttpExceptions: true }));
  const r2 = UrlFetchApp.fetch(baseSam_() + '/autenticar', {
    method: 'post', payload: { login: login, password: senha },
    followRedirects: false, muteHttpExceptions: true,
    headers: { Cookie: cookie(), Referer: baseSam_() + '/' }
  });
  guardar(r2);
  const r3 = UrlFetchApp.fetch(baseSam_() + '/painel', {
    followRedirects: false, muteHttpExceptions: true, headers: { Cookie: cookie() }
  });
  if (r2.getResponseCode() !== 303 || r3.getResponseCode() !== 200) {
    throw new Error('Login no SAM recusado (códigos ' + r2.getResponseCode() + '/' + r3.getResponseCode() +
      '). Confira login e senha na aba Usuários.');
  }
  return cookie();
}

// Se já existe uma aula desta turma nesta data, devolve o id (evita aula duplicada).
function aulaDoDia_(cookie, idTurma, dataBR) {
  const r = samReq_(cookie, 'get', '/aulas/index/' + idTurma);
  const re = /abrirAula\(\s*(\d+)\s*,\s*(\d+)\s*\)/g;
  let m;
  while ((m = re.exec(r.texto)) !== null) {
    if (m[2] !== String(idTurma)) continue;
    const trecho = r.texto.substring(Math.max(0, m.index - 300), m.index + 400);
    if (trecho.indexOf(dataBR) >= 0) return m[1];
  }
  return '';
}

function apagarGatilhos_(nomeFuncao) {
  ScriptApp.getProjectTriggers().forEach(function (t) {
    if (t.getHandlerFunction() === nomeFuncao) ScriptApp.deleteTrigger(t);
  });
}

// Lição de método de aluno SEM turma: lançamento direto (id_aula=0), sem aula nem presença.
function lancarLicaoIndividualSam_(cookie, l) {
  const r = samReq_(cookie, 'post', '/licoes/salvar_avaliacao_metodo', {
    id_membro: l.idAluno, id_aula: '0', id: '', dt_licao: l.data,
    id_material: l.idMaterial, pagina1: l.pagina1, pagina2: l.pagina2,
    licao1: l.licao1, licao2: l.licao2, observacoes: l.observacoes || '',
    id_instrutor: l.idInstrutor
  });
  const limpo = txtLimpo_(r.texto.replace(/<script[\s\S]*?<\/script>/gi, ' '));
  return { ok: /sucesso/i.test(limpo) && !/oops/i.test(limpo), modo: 'Lançada como individual (aluno sem turma)', codigo: r.codigo, resposta: limpo.substring(0, 300) };
}

// Cria SEMPRE uma lição nova (id vazio), sem passar pelo "atualizar". É usado quando o
// aluno tem mais de uma lição na mesma aula: se fosse pelo caminho normal, a segunda
// lição atualizaria a primeira em vez de criar outra.
function lancarLicaoNovaSam_(cookie, l) {
  const pres = samReq_(cookie, 'get', '/aulas/aluno_esta_presente/' + l.idAluno + '/' + l.idAula);
  if (pres.texto.trim() === '0' || pres.texto.trim() === '') {
    throw new Error('Aluno ' + l.idAluno + ' sem presença na aula ' + l.idAula + '.');
  }
  const form = samReq_(cookie, 'get', '/licoes/adicionar_licoes_notas/' + l.idAluno + '/' + l.idAula);
  const info = lerFormMetodo_(form.texto);
  const caminho = info.caminho.replace('atualizar_avaliacao_metodo', 'salvar_avaliacao_metodo');
  const r = samReq_(cookie, 'post', caminho, {
    id_membro: l.idAluno, id_aula: l.idAula, id: '', dt_licao: l.data,
    id_material: l.idMaterial, pagina1: l.pagina1, pagina2: l.pagina2,
    licao1: l.licao1, licao2: l.licao2, observacoes: l.observacoes || '',
    id_instrutor: l.idInstrutor
  });
  return { ok: /sucesso/i.test(r.texto), modo: 'CRIOU uma lição nova (aluno com mais de uma lição na aula)', codigo: r.codigo, resposta: txtLimpo_(r.texto).substring(0, 300) };
}

// Junta os registros do MESMO aluno, na MESMA data e com o MESMO método em um lançamento só
// (o SAM recusa dois lançamentos do mesmo método na mesma aula): vale a menor página/lição inicial
// e a maior página/lição final. Métodos diferentes no mesmo dia continuam separados.
function montarLancamentos_(grupo, todosRegs) {
  const mapa = {}, ordem = [];
  grupo.forEach(function (r) {
    const k = r.id_membro + '|' + r.id_material;
    if (!mapa[k]) { mapa[k] = { pend: [], ref: r }; ordem.push(k); }
    mapa[k].pend.push(r);
  });
  return ordem.map(function (k) {
    const L = mapa[k], r0 = L.ref;
    const mesmoDia = todosRegs.filter(function (x) { return x.id_membro === r0.id_membro && x.data_licao === r0.data_licao; });
    const doTrio = mesmoDia.filter(function (x) { return x.id_material === r0.id_material; });
    const metodos = {};
    mesmoDia.forEach(function (x) { metodos[x.id_material] = true; });
    function menor(campo) { return Math.min.apply(null, doTrio.map(function (x) { return Number(x[campo]); })); }
    function maior(campo) { return Math.max.apply(null, doTrio.map(function (x) { return Number(x[campo]); })); }
    const obs = [];
    doTrio.forEach(function (x) { if (x.observacoes && obs.indexOf(x.observacoes) < 0) obs.push(x.observacoes); });
    return {
      pend: L.pend, id_membro: r0.id_membro, nome: r0.nome_aluno, id_material: r0.id_material,
      nome_material: r0.nome_material, data: r0.data_licao,
      p1: String(menor('pagina1')), p2: String(maior('pagina2')), l1: String(menor('licao1')), l2: String(maior('licao2')),
      obs: obs.join(' | '), unidos: doTrio.length,
      // vários métodos no mesmo dia (e este ainda não foi enviado): cria lição nova em vez de atualizar
      forcarNovo: Object.keys(metodos).length > 1 && !doTrio.some(function (x) { return x.status === 'enviado'; })
    };
  });
}

// ---------- MSA (aula em grupo) ----------

function formUrl_(campos) {
  return campos.map(function (c) { return encodeURIComponent(c[0]) + '=' + encodeURIComponent(c[1]); }).join('&');
}

// Lê o formulário "Lições para o grupo" (aba MSA): action e campos escondidos (id_material, modo_aula, id).
function lerFormMsa_(html) {
  const i = html.indexOf('id="form_msa_grupo"');
  if (i === -1) throw new Error('Não achei o formulário do MSA na tela "Lições para o grupo".');
  const ini = html.lastIndexOf('<form', i);
  const tag = html.substring(ini, html.indexOf('>', i) + 1);
  const action = (tag.match(/action="([^"]+)"/) || [])[1];
  if (!action) throw new Error('O formulário do MSA não tem action: ' + tag.substring(0, 300));
  const fim = html.indexOf('</form>', i);
  const corpo = html.substring(i, fim === -1 ? html.length : fim);
  const oculto = {};
  const re = /<input[^>]*type="hidden"[^>]*>/g;
  let m;
  while ((m = re.exec(corpo)) !== null) {
    const n = (m[0].match(/name="([^"]+)"/) || [])[1], v = (m[0].match(/value="([^"]*)"/) || [])[1];
    if (n) oculto[n] = v == null ? '' : v;
  }
  return { caminho: action.replace(baseSam_(), ''), oculto: oculto };
}

// Lança UMA lição de grupo (MSA) para todos os presentes da aula.
function lancarMsaSam_(cookie, l) {
  const n = samReq_(cookie, 'get', '/aulas/num_alunos_presentes/' + l.idAula);
  if (/^\s*0\s*$/.test(n.texto) || !n.texto.trim()) throw new Error('O SAM diz que não há alunos presentes na aula ' + l.idAula + '.');
  const form = samReq_(cookie, 'get', '/aulas/avaliacao_aula/' + l.idAula);
  const info = lerFormMsa_(form.texto);
  const campos = [
    ['id_aula', l.idAula], ['id_material', info.oculto.id_material || '217'], ['modo_aula', info.oculto.modo_aula || 'grupo'],
    ['id', info.oculto.id || ''], ['fase_de', l.faseDe], ['fase_ate', l.faseAte],
    ['pagina_de', l.pagina1], ['pagina_ate', l.pagina2],
    // o SAM exige lição: sem número, vai "-"
    ['licao_de', l.licao1 || '-'], ['licao_ate', l.licao2 || '-']
  ];
  l.claves.forEach(function (c) { campos.push(['clave[]', c]); });
  campos.push(['observacoes', l.observacoes || '']);
  const r = samReq_(cookie, 'post', info.caminho, formUrl_(campos), 'application/x-www-form-urlencoded');
  return { ok: /sucesso/i.test(r.texto), codigo: r.codigo, resposta: txtLimpo_(r.texto).substring(0, 300),
    modo: info.oculto.id ? 'ATUALIZOU a lição de grupo ' + info.oculto.id : 'CRIOU a lição de grupo' };
}

// Lança uma lição de MSA INDIVIDUAL (Alunos > Lançar lições > MSA): sem aula, id_aula=0.
function lancarMsaIndSam_(cookie, l) {
  const campos = [
    ['id_membro', l.idAluno], ['id_aula', l.idAula || '0'], ['modo_aula', 'individual'], ['dt_licao', l.data],
    ['fase_de', l.faseDe], ['fase_ate', l.faseAte], ['pagina_de', l.pagina1], ['pagina_ate', l.pagina2],
    ['licao_de', l.licao1 || '-'], ['licao_ate', l.licao2 || '-']
  ];
  l.claves.forEach(function (c) { campos.push(['clave[]', c]); });
  campos.push(['observacoes', l.observacoes || ''], ['id_autorizante', l.idInstrutor]);
  const r = samReq_(cookie, 'post', '/licoes/salvar_msa', formUrl_(campos), 'application/x-www-form-urlencoded');
  const limpo = txtLimpo_(r.texto.replace(/<script[\s\S]*?<\/script>/gi, ' ')).substring(0, 300);
  return { ok: /sucesso/i.test(limpo) && !/oops/i.test(limpo), codigo: r.codigo, resposta: limpo,
    modo: l.idAula ? 'CRIOU lição individual de MSA dentro da aula ' + l.idAula : 'CRIOU lição individual de MSA (aluno sem turma, direto)' };
}

// Lança hinos de um aluno (Alunos > Lançar lições > Hinário). "hinos" no formato do SAM: P-461,P-1,A-1,
function lancarHinosSam_(cookie, l) {
  const campos = [
    ['id_membro', l.idAluno], ['id_aula', '0'], ['modo_aula', 'individual'], ['id', ''], ['dt_hino', l.data],
    ['tmp_hino', ''], ['voz', ''], ['hinos', String(l.hinos).split(',').filter(String).join(',') + ','],
    ['observacoes', l.observacoes || ''], ['id_instrutor', l.idInstrutor]
  ];
  const r = samReq_(cookie, 'post', '/licoes/salvar_hino', formUrl_(campos), 'application/x-www-form-urlencoded');
  const limpo = txtLimpo_(r.texto.replace(/<script[\s\S]*?<\/script>/gi, ' ')).substring(0, 300);
  return { ok: /sucesso/i.test(r.texto) && !/oops|já cadastrado/i.test(r.texto), codigo: r.codigo, resposta: limpo, modo: 'CRIOU lançamento de hino(s)' };
}

// Lança uma prova de MSA (Alunos > Lançar lições > Prova). mtd_type=1 (MSA); os campos de módulo (MTS) vão vazios.
function lancarProvaSam_(cookie, l) {
  const campos = [
    ['id_membro', l.idAluno], ['id_aula', '0'], ['dt_nota', l.data], ['mtd_type', '1'], ['fase_de', l.faseDe], ['fase_ate', l.faseAte],
    ['modulo_de', ''], ['modulo_ate', ''], ['nota', l.nota], ['observacoes', l.observacoes || ''], ['id_autorizante', l.idInstrutor]
  ];
  const r = samReq_(cookie, 'post', '/licoes/salvar_nota_prova', formUrl_(campos), 'application/x-www-form-urlencoded');
  const limpo = txtLimpo_(r.texto.replace(/<script[\s\S]*?<\/script>/gi, ' ')).substring(0, 300);
  return { ok: /sucesso/i.test(r.texto) && !/oops/i.test(r.texto), codigo: r.codigo, resposta: limpo, modo: 'CRIOU lançamento de prova' };
}

// Lança escalas de um aluno (Alunos > Lançar lições > Escalas). id_material fixo 3, como no formulário do SAM.
function lancarEscalasSam_(cookie, l) {
  const campos = [
    ['id_aula', '0'], ['id_membro', l.idAluno], ['id_material', '3'], ['modo_aula', 'individual'], ['id', ''], ['dt_escala', l.data]
  ];
  String(l.escalas).split(',').filter(String).forEach(function (e) { campos.push(['escalas[]', e]); });
  campos.push(['observacoes', l.observacoes || ''], ['id_instrutor', l.idInstrutor]);
  const r = samReq_(cookie, 'post', '/licoes/salvar_escala', formUrl_(campos), 'application/x-www-form-urlencoded');
  const limpo = txtLimpo_(r.texto.replace(/<script[\s\S]*?<\/script>/gi, ' ')).substring(0, 300);
  return { ok: /sucesso/i.test(r.texto) && !/oops/i.test(r.texto), codigo: r.codigo, resposta: limpo, modo: 'CRIOU lançamento de escala(s)' };
}

// Núcleo do envio.
// opts: todos (ignora a regra do ciclo), incluirErro, simular, agendarContinuacao, filtro(r) (só os registros para os quais devolve true)
function enviarPendentes_(opts) {
  opts = opts || {};
  const inicio = Date.now();
  const cicloAtual = hojeISO_().substring(0, 7);
  const ctx = registrosAba_();
  const status = opts.incluirErro ? ['pendente', 'erro'] : ['pendente'];
  const alvoTodos = lerRegistros_(ctx).filter(function (r) {
    return status.indexOf(r.status) >= 0 && !dataFutura_(r.data_licao) && (opts.todos || cicloDe_(r.data_licao) < cicloAtual) && (!opts.filtro || opts.filtro(r));
  });
  const alvo = alvoTodos.filter(function (r) { return TIPOS_ESPECIAIS.indexOf(r.tipo) < 0; });
  const alvoTurma = alvo.filter(function (r) { return !!r.id_turma; });
  const alvoSem = alvo.filter(function (r) { return !r.id_turma; });
  const alvoPres = alvoTodos.filter(function (r) { return r.tipo === 'presenca'; });
  const alvoEsc = alvoTodos.filter(function (r) { return r.tipo === 'escala'; });
  const alvoProva = alvoTodos.filter(function (r) { return r.tipo === 'prova'; });
  const alvoHino = alvoTodos.filter(function (r) { return r.tipo === 'hino'; });
  const alvoMsa = alvoTodos.filter(function (r) { return r.tipo === 'msa'; });
  const alvoInd = alvoTodos.filter(function (r) { return r.tipo === 'msa_ind'; });
  const alvoPresMsa = alvoTodos.filter(function (r) { return r.tipo === 'presenca_msa'; });
  Logger.log('Registros a enviar: ' + alvoTodos.length + ' (método ' + alvo.length + ' [sem turma ' + alvoSem.length + '], presenças ' + alvoPres.length + ', presenças MSA ' + alvoPresMsa.length + ', MSA grupo ' + alvoMsa.length + ', MSA individual ' + alvoInd.length + ', hinos ' + alvoHino.length + ', escalas ' + alvoEsc.length + ', provas ' + alvoProva.length + ')' + (opts.simular ? ' (SIMULAÇÃO: nada será enviado)' : ''));

  const todosRegs = lerRegistros_(ctx).filter(function (r) { return TIPOS_ESPECIAIS.indexOf(r.tipo) < 0; });
  // presenças de qualquer status: se só uma lição for reenviada, a lista de presentes continua completa
  const presTodas = lerRegistros_(ctx).filter(function (r) { return r.tipo === 'presenca' || r.tipo === 'presenca_msa'; });

  // agrupa por instrutor -> turma+data
  const porInstrutor = {};
  // grupo = turma + data. Além das lições guarda quem está presente (g.presentes) e as presenças de origem (g.presRegs).
  function grupoDe(email, idTurma, data) {
    const gi = porInstrutor[email] || (porInstrutor[email] = {});
    const k = idTurma + '|' + data;
    if (!gi[k]) { gi[k] = []; gi[k].idTurma = idTurma; gi[k].dataBR = data; gi[k].presentes = []; gi[k].presRegs = []; }
    return gi[k];
  }
  alvoTurma.forEach(function (r) { grupoDe(r.instrutor_email, r.id_turma, r.data_licao).push(r); });

  // presenças marcadas: cada aluno vai para a turma que a planilha diz (só quem tem turma)
  const turmaDe = {};
  if (alvoPres.length) alunosLinhas_().forEach(function (l) { if (l.id_membro && l.id_turma) turmaDe[l.id_membro] = l.id_turma; });
  alvoPres.forEach(function (pr) {
    pr.falhas = []; pr.nTurmas = 0;
    String(pr.presentes).split(',').filter(String).forEach(function (id) {
      const t = turmaDe[id];
      if (!t) return;
      const g = grupoDe(pr.instrutor_email, t, pr.data_licao);
      if (g.presentes.indexOf(id) < 0) g.presentes.push(id);
      if (g.presRegs.indexOf(pr) < 0) { g.presRegs.push(pr); pr.nTurmas++; }
    });
  });

  const turmaDeTodos = {};
  if (alvoTurma.length) alunosLinhas_().forEach(function (l) { if (l.id_membro && l.id_turma) turmaDeTodos[l.id_membro] = l.id_turma; });
  Object.keys(porInstrutor).forEach(function (em) {
    Object.keys(porInstrutor[em]).forEach(function (k) {
      const g = porInstrutor[em][k];
      presTodas.forEach(function (pr) {
        if (pr.tipo !== 'presenca' || pr.data_licao !== g.dataBR) return;   // presença da aula: união de todos os instrutores
        String(pr.presentes).split(',').filter(String).forEach(function (id) {
          if (turmaDeTodos[id] === g.idTurma && g.presentes.indexOf(id) < 0) g.presentes.push(id);
        });
      });
    });
  });

  // alunos sem turma: lançamento direto, agrupado por data
  const semPorEmail = {};
  alvoSem.forEach(function (r) {
    const m = semPorEmail[r.instrutor_email] || (semPorEmail[r.instrutor_email] = {});
    (m[r.data_licao] = m[r.data_licao] || []).push(r);
    if (!porInstrutor[r.instrutor_email]) porInstrutor[r.instrutor_email] = {};
  });
  const presPorEmail = {};
  alvoPres.forEach(function (r) {
    (presPorEmail[r.instrutor_email] = presPorEmail[r.instrutor_email] || []).push(r);
    if (!porInstrutor[r.instrutor_email]) porInstrutor[r.instrutor_email] = {};
  });

  const resumo = { enviados: 0, erros: 0, interrompido: false };
  function marcar(r, st, retorno, extra) {
    if (opts.simular) return;
    regAtualizar_(ctx, r.id_registro, Object.assign({
      status: st, retorno_sam: String(retorno || '').substring(0, 300),
      enviado_em: st === 'enviado' ? agora_() : ''
    }, extra || {}));
    if (st === 'enviado') resumo.enviados++; else resumo.erros++;
  }

  // MSA: um "dia" por congregação + data (lição em grupo, individuais e presença). No envio, cada aluno vai para a turma que a planilha diz.
  const turmaMsaDe = {};
  if (alvoMsa.length || alvoInd.length || alvoPresMsa.length) alunosMsaLinhas_().forEach(function (l) { if (l.id_membro) turmaMsaDe[l.id_membro] = l.id_turma || ''; });
  const msaAulas = {};
  function aulaMsa(email, cong, data) {
    const m = msaAulas[email] || (msaAulas[email] = {});
    const k = cong + '|' + data;
    if (!m[k]) m[k] = { cong: cong, dataBR: data, grupo: [], inds: [], presRegs: [], presentes: [] };
    if (!porInstrutor[email]) porInstrutor[email] = {};
    return m[k];
  }
  function somaPres(A, ids) { ids.forEach(function (i) { if (i && A.presentes.indexOf(i) < 0) A.presentes.push(i); }); }
  alvoMsa.forEach(function (r) { const A = aulaMsa(r.instrutor_email, r.congregacao, r.data_licao); A.grupo.push(r); somaPres(A, String(r.presentes).split(',')); });
  alvoInd.forEach(function (r) { const A = aulaMsa(r.instrutor_email, r.congregacao, r.data_licao); A.inds.push(r); somaPres(A, [r.id_membro]); });
  alvoPresMsa.forEach(function (r) { const A = aulaMsa(r.instrutor_email, r.congregacao, r.data_licao); A.presRegs.push(r); });
  Object.keys(msaAulas).forEach(function (em) {
    Object.keys(msaAulas[em]).forEach(function (k) {
      const A = msaAulas[em][k];
      presTodas.forEach(function (pr) {
        if (pr.tipo === 'presenca_msa' && pr.congregacao === A.cong && pr.data_licao === A.dataBR) somaPres(A, String(pr.presentes).split(','));
      });
      // separa os presentes: quem tem turma vai para a aula da turma; quem não tem, direto (individual)
      A.porTurma = {}; A.semTurma = [];
      A.presentes.forEach(function (id) { const t = turmaMsaDe[id]; if (t) (A.porTurma[t] = A.porTurma[t] || []).push(id); else A.semTurma.push(id); });
    });
  });
  const hinoPorEmail = {};
  alvoHino.forEach(function (r) { (hinoPorEmail[r.instrutor_email] = hinoPorEmail[r.instrutor_email] || []).push(r); });
  Object.keys(hinoPorEmail).forEach(function (e) { if (!porInstrutor[e]) porInstrutor[e] = {}; });
  const escPorEmail = {};
  alvoEsc.forEach(function (r) { (escPorEmail[r.instrutor_email] = escPorEmail[r.instrutor_email] || []).push(r); });
  Object.keys(escPorEmail).forEach(function (e) { if (!porInstrutor[e]) porInstrutor[e] = {}; });
  const provaPorEmail = {};
  alvoProva.forEach(function (r) { (provaPorEmail[r.instrutor_email] = provaPorEmail[r.instrutor_email] || []).push(r); });
  Object.keys(provaPorEmail).forEach(function (e) { if (!porInstrutor[e]) porInstrutor[e] = {}; });
  const escalasDef = alvoEsc.length ? escalasSam_() : [];
  function nomesEscalas(ids) {
    return String(ids).split(',').map(function (i) { const e = escalasDef.filter(function (x) { return x.id === i; })[0]; return e ? e.nome : i; }).join(', ');
  }

  const emails = Object.keys(porInstrutor);
  for (let ei = 0; ei < emails.length && !resumo.interrompido; ei++) {
    const email = emails[ei];
    const grupos = porInstrutor[email];
    const u = usuarioPorEmail_(email);
    const aulasMsa = msaAulas[email] || {};
    const hinoDele = hinoPorEmail[email] || [];
    const escDele = escPorEmail[email] || [];
    const provaDele = provaPorEmail[email] || [];
    const presDele = presPorEmail[email] || [];
    const semDele = semPorEmail[email] || {};
    const todos = [].concat(hinoDele).concat(escDele).concat(provaDele).concat(presDele);
    Object.keys(grupos).forEach(function (k) { grupos[k].forEach(function (r) { todos.push(r); }); });
    Object.keys(semDele).forEach(function (d) { semDele[d].forEach(function (r) { todos.push(r); }); });
    Object.keys(aulasMsa).forEach(function (k) { const A = aulasMsa[k]; A.grupo.concat(A.inds).concat(A.presRegs).forEach(function (r) { todos.push(r); }); });

    if (opts.simular) {
      Object.keys(grupos).forEach(function (k) {
        const g = grupos[k];
        Logger.log('[' + email + '] turma ' + g.idTurma + ' em ' + g.dataBR + ' | presentes (' + presentesDoGrupo_(g).length + ')' +
          (g.length ? '' : ' | só presença, sem lições') +
          (u && u.login && u.senha && u.idInstrutor ? '' : '  ⚠ instrutor sem login/senha/id'));
        montarLancamentos_(g, todosRegs).forEach(function (L) {
          Logger.log('    • ' + L.nome + ' — ' + L.nome_material + ': pág. ' + L.p1 + '–' + L.p2 + ', lição ' + L.l1 + '–' + L.l2 +
            (L.unidos > 1 ? '  (UNE ' + L.unidos + ' registros em 1 lançamento)' : '') +
            (L.forcarNovo ? '  (lição nova: mais de um método no dia)' : ''));
        });
      });
      Object.keys(semDele).forEach(function (d) {
        montarLancamentos_(semDele[d], todosRegs.filter(function (x) { return !x.id_turma && (x.status === 'pendente' || x.status === 'erro'); })).forEach(function (L) {
          Logger.log('[' + email + '] SEM TURMA (direto) ' + L.nome + ' em ' + d + ' — ' + L.nome_material + ': pág. ' + L.p1 + '–' + L.p2 + ', lição ' + L.l1 + '–' + L.l2 +
            (L.unidos > 1 ? '  (UNE ' + L.unidos + ' registros em 1 lançamento)' : '') +
            (u && u.login && u.senha && u.idInstrutor ? '' : '  ⚠ instrutor sem login/senha/id'));
        });
      });
      Object.keys(aulasMsa).forEach(function (k) {
        const A = aulasMsa[k];
        Logger.log('[' + email + '] MSA ' + A.cong.split(' - ')[0] + ' em ' + A.dataBR + ' | presentes (' + A.presentes.length + '): ' +
          Object.keys(A.porTurma).map(function (t) { return 'turma ' + t + ' ' + A.porTurma[t].length; }).concat(A.semTurma.length ? ['sem turma ' + A.semTurma.length] : []).join(', ') +
          (A.grupo.length || A.inds.length ? '' : ' | só presença, sem lições') +
          (u && u.login && u.senha && u.idInstrutor ? '' : '  ⚠ instrutor sem login/senha/id'));
        A.grupo.forEach(function (r) {
          Logger.log('    • GRUPO (todos os presentes): fases ' + r.fase_de + ' a ' + r.fase_ate + ', pág. ' + r.pagina1 + '–' + r.pagina2 +
            (r.licao1 ? ', lição ' + r.licao1 + '–' + r.licao2 : '') + (r.claves ? ', claves ' + r.claves : '') +
            (A.semTurma.length ? '  (' + A.semTurma.length + ' sem turma vão como individual direto)' : ''));
        });
        A.inds.forEach(function (r) {
          Logger.log('    • INDIVIDUAL ' + r.nome_aluno + (turmaMsaDe[r.id_membro] ? ' (dentro da aula da turma ' + turmaMsaDe[r.id_membro] + ')' : ' (sem turma, direto)') + ': fases ' + r.fase_de + ' a ' + r.fase_ate + ', pág. ' + r.pagina1 + '–' + r.pagina2 +
            (r.licao1 ? ', lição ' + r.licao1 + '–' + r.licao2 : ', sem lição ("-")') + (r.claves ? ', claves ' + r.claves : ''));
        });
      });
      provaDele.forEach(function (r) {
        Logger.log('[' + email + '] PROVA MSA ' + r.nome_aluno + ' em ' + r.data_licao + ': fases ' + r.fase_de + ' a ' + r.fase_ate + ', nota ' + r.nota +
          (u && u.login && u.senha && u.idInstrutor ? '' : '  ⚠ instrutor sem login/senha/id'));
      });
      escDele.forEach(function (r) {
        Logger.log('[' + email + '] ESCALAS ' + r.nome_aluno + ' em ' + r.data_licao + ': ' + nomesEscalas(r.escalas) +
          (u && u.login && u.senha && u.idInstrutor ? '' : '  ⚠ instrutor sem login/senha/id'));
      });
      hinoDele.forEach(function (r) {
        Logger.log('[' + email + '] HINOS ' + r.nome_aluno + ' em ' + r.data_licao + ': ' + String(r.hinos).split(',').map(function (h) {
          return h.split('-')[1] + (h[0] === 'P' ? ' principal' : ' alternativa'); }).join(', ') +
          (u && u.login && u.senha && u.idInstrutor ? '' : '  ⚠ instrutor sem login/senha/id'));
      });
      continue;
    }
    if (!u || !u.login || !u.senha || !u.idInstrutor) {
      todos.forEach(function (r) { marcar(r, 'erro', 'Instrutor sem login, senha ou id_instrutor na aba Usuários.'); });
      continue;
    }
    let cookie;
    try { cookie = loginSamUsuario_(u.login, u.senha); }
    catch (e) { todos.forEach(function (r) { marcar(r, 'erro', e.message); }); continue; }

    const chaves = Object.keys(grupos);
    for (let gi = 0; gi < chaves.length; gi++) {
      if (Date.now() - inicio > ENVIO.LIMITE_MS) { resumo.interrompido = true; break; }
      const g = grupos[chaves[gi]];
      const idTurma = g.idTurma, dataBR = g.dataBR;
      let idAula = '';
      try {
        idAula = (g.filter(function (r) { return r.id_aula; })[0] || {}).id_aula || aulaDoDia_(cookie, idTurma, dataBR);
        if (!idAula) idAula = abrirAulaSam_(cookie, idTurma, u.idInstrutor, dataBR).idAula;
        marcarPresencaSam_(cookie, idAula, presentesDoGrupo_(g));
      } catch (e) {
        g.forEach(function (r) { marcar(r, 'erro', 'Aula/presença: ' + e.message); });
        g.presRegs.forEach(function (pr) { pr.falhas.push('turma ' + idTurma + ': ' + e.message); });
        continue;
      }
      const lancs = montarLancamentos_(g, todosRegs);
      for (let li = 0; li < lancs.length; li++) {
        const L = lancs[li];
        if (Date.now() - inicio > ENVIO.LIMITE_MS) { resumo.interrompido = true; break; }
        const nota = L.unidos > 1 ? ' [unificou ' + L.unidos + ' registros: pág. ' + L.p1 + '–' + L.p2 + ', lição ' + L.l1 + '–' + L.l2 + ']' : '';
        try {
          const res = (L.forcarNovo ? lancarLicaoNovaSam_ : lancarLicaoSam_)(cookie, {
            idAluno: L.id_membro, idAula: idAula, data: L.data, idMaterial: L.id_material,
            pagina1: L.p1, pagina2: L.p2, licao1: L.l1, licao2: L.l2,
            observacoes: L.obs, idInstrutor: u.idInstrutor
          });
          L.pend.forEach(function (r) {
            if (res.ok) marcar(r, 'enviado', res.modo + nota, { id_aula: idAula });
            else marcar(r, 'erro', 'SAM respondeu: ' + res.resposta, { id_aula: idAula });
          });
        } catch (e) { L.pend.forEach(function (r) { marcar(r, 'erro', e.message, { id_aula: idAula }); }); }
      }
    }

    // presenças marcadas: enviadas junto com a aula de cada turma (só se todas as turmas deram certo)
    if (!resumo.interrompido) {
      presDele.forEach(function (pr) {
        if (!pr.nTurmas) marcar(pr, 'enviado', 'Presença só de alunos sem turma: nada a marcar no SAM (as lições vão direto).');
        else if (pr.falhas.length) marcar(pr, 'erro', 'Presença: ' + pr.falhas.join(' | '));
        else marcar(pr, 'enviado', 'Presença marcada em ' + pr.nTurmas + ' turma(s).');
      });
    }

    // Aluno sem turma: lição direta (individual), uma por aluno/método/data
    const pendSem = todosRegs.filter(function (x) { return !x.id_turma && (x.status === 'pendente' || x.status === 'erro'); });
    Object.keys(semDele).forEach(function (d) {
      if (resumo.interrompido) return;
      const lancsSem = montarLancamentos_(semDele[d], pendSem);
      for (let si2 = 0; si2 < lancsSem.length; si2++) {
        const L = lancsSem[si2];
        if (Date.now() - inicio > ENVIO.LIMITE_MS) { resumo.interrompido = true; break; }
        const nota = L.unidos > 1 ? ' [unificou ' + L.unidos + ' registros: pág. ' + L.p1 + '–' + L.p2 + ', lição ' + L.l1 + '–' + L.l2 + ']' : '';
        try {
          const res = lancarLicaoIndividualSam_(cookie, {
            idAluno: L.id_membro, data: L.data, idMaterial: L.id_material, pagina1: L.p1, pagina2: L.p2,
            licao1: L.l1, licao2: L.l2, observacoes: L.obs, idInstrutor: u.idInstrutor
          });
          L.pend.forEach(function (r) {
            if (res.ok) marcar(r, 'enviado', res.modo + nota);
            else marcar(r, 'erro', 'SAM respondeu: ' + res.resposta);
          });
        } catch (e) { L.pend.forEach(function (r) { marcar(r, 'erro', e.message); }); }
      }
    });

    // MSA: para cada dia (congregação + data), uma aula por turma (abre a turma, marca a presença e lança o grupo e as individuais
    // DENTRO da aula). Quem não tem turma vai direto, como individual (id_aula=0), inclusive quando a lição é "em grupo".
    Object.keys(aulasMsa).forEach(function (k) {
      if (resumo.interrompido) return;
      if (Date.now() - inicio > ENVIO.LIMITE_MS) { resumo.interrompido = true; return; }
      const A = aulasMsa[k];
      const falhasPres = [];
      const falhasGrupo = {};   // id_registro -> [mensagens]
      A.grupo.forEach(function (r) { falhasGrupo[r.id_registro] = []; });
      // alunos de cada aula de grupo (sem lista = lição antiga, vale para todos os presentes)
      function alunosDoGrupo(r) { const l = String(r.presentes).split(',').filter(String); return l.length ? l : A.presentes; }
      // aula de grupo sem conteúdo = só presença: não há lição a lançar
      function soPresenca(r) { return !r.fase_de && !r.fase_ate && !r.pagina1 && !r.pagina2; }
      const turmasTocadas = {};
      const idsAulas = [];
      function indSam(r, idAula, idAluno) {
        return lancarMsaIndSam_(cookie, {
          idAluno: idAluno, idAula: idAula, data: r.data_licao, faseDe: r.fase_de, faseAte: r.fase_ate, pagina1: r.pagina1, pagina2: r.pagina2,
          licao1: r.licao1, licao2: r.licao2, claves: r.claves ? r.claves.split(',') : [], observacoes: r.observacoes, idInstrutor: u.idInstrutor
        });
      }
      const indFeitos = {};
      Object.keys(A.porTurma).forEach(function (idTurma) {
        let idAula = '';
        try {
          idAula = aulaDoDia_(cookie, idTurma, A.dataBR);
          if (!idAula) idAula = abrirAulaSam_(cookie, idTurma, u.idInstrutor, A.dataBR).idAula;
          marcarPresencaSam_(cookie, idAula, A.porTurma[idTurma]);
          idsAulas.push(idAula);
        } catch (e) {
          falhasPres.push('turma ' + idTurma + ': ' + e.message);
          A.grupo.forEach(function (r) { falhasGrupo[r.id_registro].push('turma ' + idTurma + ': Aula/presença: ' + e.message); });
          A.inds.forEach(function (r) { if (A.porTurma[idTurma].indexOf(r.id_membro) >= 0) indFeitos[r.id_registro] = { ok: false, msg: 'Aula/presença: ' + e.message }; });
          return;
        }
        A.grupo.forEach(function (r) {
          if (soPresenca(r)) return;
          // alunos deste grupo que estão nesta turma
          const nGrupo = alunosDoGrupo(r).filter(function (id) { return A.porTurma[idTurma].indexOf(id) >= 0; });
          if (!nGrupo.length) return;
          turmasTocadas[r.id_registro] = (turmasTocadas[r.id_registro] || 0) + 1;
          try {
            if (nGrupo.length === A.porTurma[idTurma].length) {
              // o grupo é a turma toda presente: lição em grupo dentro da aula
              const res = lancarMsaSam_(cookie, {
                idAula: idAula, faseDe: r.fase_de, faseAte: r.fase_ate, pagina1: r.pagina1, pagina2: r.pagina2,
                licao1: r.licao1, licao2: r.licao2, claves: r.claves ? r.claves.split(',') : [], observacoes: r.observacoes
              });
              if (!res.ok) falhasGrupo[r.id_registro].push('turma ' + idTurma + ': SAM respondeu: ' + res.resposta);
            } else {
              // o grupo é só parte da turma: o SAM aplicaria a lição em grupo a todos os presentes da aula,
              // então ela vai como individual (dentro da aula) para cada aluno do grupo
              nGrupo.forEach(function (id) {
                const res = indSam(r, idAula, id);
                if (!res.ok) falhasGrupo[r.id_registro].push('aluno ' + id + ' (turma ' + idTurma + '): SAM respondeu: ' + res.resposta);
              });
            }
          } catch (e) { falhasGrupo[r.id_registro].push('turma ' + idTurma + ': ' + e.message); }
        });
        A.inds.forEach(function (r) {
          if (A.porTurma[idTurma].indexOf(r.id_membro) < 0) return;
          try {
            const res = indSam(r, idAula, r.id_membro);
            indFeitos[r.id_registro] = res.ok ? { ok: true, msg: res.modo, idAula: idAula } : { ok: false, msg: 'SAM respondeu: ' + res.resposta, idAula: idAula };
          } catch (e) { indFeitos[r.id_registro] = { ok: false, msg: e.message, idAula: idAula }; }
        });
      });
      // alunos sem turma: direto. A lição em grupo vira uma individual para cada um deles.
      A.semTurma.forEach(function (id) {
        A.grupo.forEach(function (r) {
          if (soPresenca(r) || alunosDoGrupo(r).indexOf(id) < 0) return;
          try {
            const res = indSam(r, '0', id);
            if (!res.ok) falhasGrupo[r.id_registro].push('aluno ' + id + ' (sem turma): SAM respondeu: ' + res.resposta);
          } catch (e) { falhasGrupo[r.id_registro].push('aluno ' + id + ' (sem turma): ' + e.message); }
        });
        A.inds.forEach(function (r) {
          if (r.id_membro !== id) return;
          try {
            const res = indSam(r, '0', id);
            indFeitos[r.id_registro] = res.ok ? { ok: true, msg: res.modo } : { ok: false, msg: 'SAM respondeu: ' + res.resposta };
          } catch (e) { indFeitos[r.id_registro] = { ok: false, msg: e.message }; }
        });
      });
      A.grupo.forEach(function (r) {
        const f = falhasGrupo[r.id_registro];
        if (soPresenca(r)) {
          if (falhasPres.length) marcar(r, 'erro', 'Presença: ' + falhasPres.join(' | '));
          else marcar(r, 'enviado', 'Aula só de presença: presença marcada em ' + Object.keys(A.porTurma).length + ' turma(s)' + (A.semTurma.length ? ' (' + A.semTurma.length + ' aluno(s) sem turma, nada a marcar)' : '') + '.');
          return;
        }
        if (!f.length) marcar(r, 'enviado', 'Lição em grupo lançada (' + (turmasTocadas[r.id_registro] || 0) + ' turma(s)' + (A.semTurma.length ? ', ' + A.semTurma.length + ' aluno(s) sem turma como individual' : '') + ').', { id_aula: idsAulas.join(',') });
        else marcar(r, 'erro', f.join(' | '));
      });
      A.inds.forEach(function (r) {
        const x = indFeitos[r.id_registro];
        if (!x) marcar(r, 'erro', 'Aluno sem presença neste dia.');
        else marcar(r, x.ok ? 'enviado' : 'erro', x.msg, x.idAula ? { id_aula: x.idAula } : undefined);
      });
      A.presRegs.forEach(function (pr) {
        if (falhasPres.length) marcar(pr, 'erro', 'Presença: ' + falhasPres.join(' | '));
        else marcar(pr, 'enviado', 'Presença marcada (' + A.presentes.length + ' presente(s); ' + Object.keys(A.porTurma).length + ' turma(s)' + (A.semTurma.length ? ', ' + A.semTurma.length + ' sem turma' : '') + ').');
      });
    });

    // Hinos: lançamento direto, um pedido por registro (vários hinos de uma vez)
    for (let hi = 0; hi < hinoDele.length; hi++) {
      if (Date.now() - inicio > ENVIO.LIMITE_MS) { resumo.interrompido = true; break; }
      const r = hinoDele[hi];
      try {
        const res = lancarHinosSam_(cookie, { idAluno: r.id_membro, data: r.data_licao, hinos: r.hinos, observacoes: r.observacoes, idInstrutor: u.idInstrutor });
        if (res.ok) marcar(r, 'enviado', res.modo);
        else marcar(r, 'erro', 'SAM respondeu: ' + res.resposta);
      } catch (e) { marcar(r, 'erro', e.message); }
    }

    // Provas de MSA: lançamento direto
    for (let pi = 0; pi < provaDele.length; pi++) {
      if (Date.now() - inicio > ENVIO.LIMITE_MS) { resumo.interrompido = true; break; }
      const r = provaDele[pi];
      try {
        const res = lancarProvaSam_(cookie, { idAluno: r.id_membro, data: r.data_licao, faseDe: r.fase_de, faseAte: r.fase_ate, nota: r.nota, observacoes: r.observacoes, idInstrutor: u.idInstrutor });
        if (res.ok) marcar(r, 'enviado', res.modo);
        else marcar(r, 'erro', 'SAM respondeu: ' + res.resposta);
      } catch (e) { marcar(r, 'erro', e.message); }
    }

    // Escalas: lançamento direto, um pedido por registro (várias escalas de uma vez)
    for (let si = 0; si < escDele.length; si++) {
      if (Date.now() - inicio > ENVIO.LIMITE_MS) { resumo.interrompido = true; break; }
      const r = escDele[si];
      try {
        const res = lancarEscalasSam_(cookie, { idAluno: r.id_membro, data: r.data_licao, escalas: r.escalas, observacoes: r.observacoes, idInstrutor: u.idInstrutor });
        if (res.ok) marcar(r, 'enviado', res.modo);
        else marcar(r, 'erro', 'SAM respondeu: ' + res.resposta);
      } catch (e) { marcar(r, 'erro', e.message); }
    }
  }

  Logger.log('Enviados: ' + resumo.enviados + ' | Erros: ' + resumo.erros +
    (resumo.interrompido ? ' | INTERROMPIDO por tempo' : ''));
  if (resumo.interrompido && opts.agendarContinuacao) {
    PropertiesService.getScriptProperties().setProperty('ENVIO_TODOS', opts.todos ? '1' : '');
    apagarGatilhos_('continuarEnvio');
    ScriptApp.newTrigger('continuarEnvio').timeBased().after(60 * 1000).create();
    Logger.log('Continuação agendada para daqui a 1 minuto.');
  }
  return resumo;
}

// ids presentes de um grupo (turma + data): quem foi marcado presente + quem passou lição
function presentesDoGrupo_(g) {
  const ids = g.presentes.slice();
  g.forEach(function (r) { if (ids.indexOf(r.id_membro) < 0) ids.push(r.id_membro); });
  return ids;
}

// ---------- funções para rodar ----------

// Gatilho mensal (dia 1º): envia as lições dos meses anteriores.
function enviarCicloAnterior() {
  apagarGatilhos_('continuarEnvio');
  return enviarPendentes_({ incluirErro: true, agendarContinuacao: true });
}

function continuarEnvio() {
  apagarGatilhos_('continuarEnvio');
  const todos = PropertiesService.getScriptProperties().getProperty('ENVIO_TODOS') === '1';
  return enviarPendentes_({ incluirErro: false, todos: todos, agendarContinuacao: true });
}

// Só mostra no log o que SERIA enviado (todos os pendentes). Não mexe em nada.
function TESTE_simularEnvio() {
  enviarPendentes_({ todos: true, incluirErro: true, simular: true });
}

// ATENÇÃO: envia de verdade TODOS os pendentes, de qualquer mês, para o SAM.
function TESTE_enviarTudoPendenteAgora() {
  enviarPendentes_({ todos: true, incluirErro: true, agendarContinuacao: true });
}

// O envio agora é feito pelo botão "Registrar no SAM" (só o encarregado de orquestra). Se você já criou o gatilho mensal
// antigo, rode esta função uma vez para removê-lo.
function REMOVER_gatilhoMensal() {
  apagarGatilhos_('enviarCicloAnterior');
  apagarGatilhos_('continuarEnvio');
  Logger.log('Gatilhos de envio automático removidos.');
}

// ---------- botões do site: Simular Teste e Registrar no SAM (por aula) ----------

// Registros pendentes (ou com erro) de uma aula = congregação + data, que o usuário enxerga.
// soMeus: só os que ele mesmo lançou.
function registrosDaAula_(email, cong, dataBR, soMeus) {
  const vejo = acessoRegistro_(email);
  return lerRegistros_(registrosAba_()).filter(function (r) {
    return (r.status === 'pendente' || r.status === 'erro') && r.congregacao === cong && r.data_licao === dataBR &&
      vejo(r) && (!soMeus || r.instrutor_email === email);
  });
}

function apiSimularAula(token, p) {
  return responder_(function () {
    p = p || {};
    return simularAula_(sessao_(token).email, txt_(p.congregacao), txt_(p.data));
  });
}

function apiRegistrarAula(token, p) {
  return responder_(function () {
    p = p || {};
    return registrarAula_(sessao_(token).email, txt_(p.congregacao), txt_(p.data));
  });
}

// Envia de verdade os registros da aula. Só quem tem a caixa enviar_sam na aba Permissões.
function registrarAula_(email, cong, dataBR) {
  exigirPermissao_(email, 'enviar_sam', 'registrar a aula no SAM');
  if (!congsVisiveis_(email)[cong]) throw new Error('Você não tem acesso a esta congregação.');
  if (dataFutura_(dataBR)) throw new Error('Esta aula está com a data ' + dataBR + ', que ainda não chegou. Só é possível enviar ao SAM aulas com a data de hoje ou anterior. Altere a data da aula (se tiver permissão) ou aguarde o dia.');
  return comLock_(function () {
    const ids = {};
    registrosDaAula_(email, cong, dataBR, false).forEach(function (r) { ids[r.id_registro] = true; });
    if (!Object.keys(ids).length) throw new Error('Não há registros pendentes nesta aula (talvez já tenham sido enviados).');
    const resumo = enviarPendentes_({ todos: true, incluirErro: true, agendarContinuacao: false, filtro: function (r) { return !!ids[r.id_registro]; } });
    const depois = lerRegistros_(registrosAba_()).filter(function (r) { return ids[r.id_registro]; });
    const nomeDe = function (r) { return r.nome_aluno || (r.tipo === 'presenca' ? 'Presença do Método' : r.tipo === 'presenca_msa' ? 'Presença do MSA' : r.tipo === 'msa' ? 'Lição em grupo de MSA' : r.tipo); };
    return {
      enviados: depois.filter(function (r) { return r.status === 'enviado'; }).length,
      restantes: depois.filter(function (r) { return r.status !== 'enviado'; }).map(function (r) { return { nome: nomeDe(r), status: r.status, texto: r.retorno_sam }; }),
      interrompido: !!(resumo && resumo.interrompido)
    };
  });
}

function textoHinoSim_(tok) {
  const m = String(tok).match(/^([PA])-(\d+)$/);
  return m ? 'hino ' + m[2] + (m[1] === 'P' ? ' (principal)' : ' (alternativa)') : String(tok);
}

// Simulação: NÃO lança nada. Entra no SAM com o login de quem clicou (só leitura) e explica o que seria feito.
// Encarregado: a aula inteira. Instrutor: só o que ele lançou.
function simularAula_(email, cong, dataBR) {
  exigirPermissao_(email, 'simular_envio', 'simular o envio');
  if (!congsVisiveis_(email)[cong]) throw new Error('Você não tem acesso a esta congregação.');
  const enc = !!congsEncarregado_(email)[cong] || permissoes_(email).enviar_sam;
  const regs = registrosDaAula_(email, cong, dataBR, !enc);
  if (!regs.length) throw new Error('Não há registros pendentes para simular nesta aula.');
  const linhas = [];
  function L(nivel, texto) { linhas.push({ nivel: nivel, texto: texto }); }

  if (dataFutura_(dataBR)) L('erro', 'A data da aula (' + dataBR + ') ainda não chegou: o SAM só recebe aulas com a data de hoje ou anterior. Altere a data da aula ou aguarde o dia para enviar.');

  // 1) login de quem clicou
  const u = usuarioPorEmail_(email);
  let cookie = null;
  if (!u || !u.login || !u.senha) L('aviso', 'Seu login do SAM não está cadastrado na aba ID Usuários: não consegui conferir as aulas no SAM, só o plano abaixo.');
  else {
    try { cookie = loginSamUsuario_(u.login, u.senha); L('ok', 'Login no SAM confirmado com o seu usuário.'); }
    catch (e) { L('erro', 'Login no SAM recusado: ' + e.message); }
  }
  // 2) cada instrutor precisa de login, senha e id para o envio real
  const instrs = {};
  regs.forEach(function (r) { instrs[r.instrutor_email] = true; });
  Object.keys(instrs).forEach(function (em) {
    const x = usuarioPorEmail_(em);
    if (!x || !x.login || !x.senha || !x.idInstrutor) L('erro', (x ? x.nome : em) + ': falta login, senha ou id de instrutor na aba ID Usuários — o que ele lançou não poderá ser enviado.');
  });

  // dados de apoio
  const porId = {}, msaPorId = {};
  alunosLinhas_().forEach(function (o) { if (!porId[o.id_membro]) porId[o.id_membro] = o; });
  alunosMsaLinhas_().forEach(function (o) { if (!msaPorId[o.id_membro]) msaPorId[o.id_membro] = o; });
  const nomeAluno = function (id) { return (porId[id] && porId[id].nome) || (msaPorId[id] && msaPorId[id].nome) || id; };
  const nomeEsc = {}; escalasSam_().forEach(function (e) { nomeEsc[e.id] = e.nome; });
  const cacheAula = {};
  function aulaSam(idTurma) {
    if (!cookie) return null;
    if (!(idTurma in cacheAula)) {
      try { cacheAula[idTurma] = aulaDoDia_(cookie, idTurma, dataBR) || ''; }
      catch (e) { cacheAula[idTurma] = null; L('erro', 'Não consegui consultar a turma ' + idTurma + ' no SAM: ' + e.message); }
    }
    return cacheAula[idTurma];
  }
  function quando(idTurma) {
    const a = aulaSam(idTurma);
    return a ? 'a aula de ' + dataBR + ' já está aberta no SAM (nº ' + a + ')' : cookie ? 'a aula de ' + dataBR + ' será aberta no SAM' : 'a aula de ' + dataBR + ' seria aberta no SAM';
  }
  function pgLic(r) { return 'páginas ' + r.pagina1 + '–' + r.pagina2 + (r.licao1 ? ', lição ' + r.licao1 + '–' + r.licao2 : ''); }
  function nomeInstr(em) { const x = usuarioPorEmail_(em); return x && x.nome ? x.nome : em; }
  const varios = Object.keys(instrs).length > 1;
  // a presença vale para a aula toda, de qualquer instrutor
  const uniM = {}, uniS = {};
  registrosDaAula_(email, cong, dataBR, false).forEach(function (r) {
    if (r.tipo !== 'presenca' && r.tipo !== 'presenca_msa') return;
    String(r.presentes).split(',').filter(String).forEach(function (i) { (r.tipo === 'presenca' ? uniM : uniS)[i] = true; });
  });

  Object.keys(instrs).forEach(function (em) {
    const meus = regs.filter(function (r) { return r.instrutor_email === em; });
    const pre = varios ? '[' + nomeInstr(em).split(' ')[0] + '] ' : '';
    const presM = {}, presS = {};
    meus.filter(function (r) { return r.tipo === 'presenca'; }).forEach(function (r) { String(r.presentes).split(',').filter(String).forEach(function (i) { presM[i] = true; }); });
    meus.filter(function (r) { return r.tipo === 'presenca_msa'; }).forEach(function (r) { String(r.presentes).split(',').filter(String).forEach(function (i) { presS[i] = true; }); });

    // presença do Método: uma aula por turma
    const turmasM = {}, semM = [];
    Object.keys(presM).forEach(function (id) { const o = porId[id]; if (o && o.id_turma) (turmasM[o.id_turma] = turmasM[o.id_turma] || { t: o, ids: [] }).ids.push(id); else semM.push(id); });
    Object.keys(turmasM).forEach(function (t) {
      const g = turmasM[t];
      L('ok', pre + 'Método — turma ' + g.t.curso + ' (' + g.t.nome_turma + '): ' + quando(t) + ' e a presença será marcada para ' + g.ids.map(nomeAluno).join(', ') + '.');
    });
    if (semM.length) L('ok', pre + 'Método — ' + semM.map(nomeAluno).join(', ') + ': presente(s), mas sem turma; não há presença a marcar no SAM.');
    meus.filter(function (r) { return !r.tipo || r.tipo === 'metodo'; }).forEach(function (r) {
      const desc = r.nome_aluno + ': ' + pgLic(r) + ' (' + r.nome_material + ')';
      if (r.id_turma) {
        if (!uniM[r.id_membro]) L('erro', pre + r.nome_aluno + ': tem turma, mas não está na presença desta data — a lição não poderá ser lançada.');
        else L('ok', pre + desc + ' será lançada dentro da aula da turma ' + r.nome_turma + '.');
      } else L('ok', pre + desc + ' será lançada direto, como lição individual, pois ele não tem turma.');
    });

    // MSA: presença -> aula por turma; grupo; individuais
    const turmasS = {}, semS = [];
    Object.keys(presS).forEach(function (id) { const o = msaPorId[id]; if (o && o.id_turma) (turmasS[o.id_turma] = turmasS[o.id_turma] || { t: o, ids: [] }).ids.push(id); else semS.push(id); });
    Object.keys(turmasS).forEach(function (t) {
      const g = turmasS[t];
      L('ok', pre + 'MSA — turma ' + g.t.curso + ' (' + g.t.nome_turma + '): ' + quando(t) + ' e a presença será marcada para ' + g.ids.map(nomeAluno).join(', ') + '.');
    });
    if (semS.length) L('ok', pre + 'MSA — ' + semS.map(nomeAluno).join(', ') + ': presente(s) sem turma; não há presença a marcar no SAM.');
    // turmas do MSA com todos os presentes da aula (união de todos os instrutores)
    const turmasU = {};
    Object.keys(uniS).forEach(function (id) { const o = msaPorId[id]; if (o && o.id_turma) (turmasU[o.id_turma] = turmasU[o.id_turma] || { t: o, ids: [] }).ids.push(id); });
    meus.filter(function (r) { return r.tipo === 'msa'; }).forEach(function (r) {
      const lista = String(r.presentes).split(',').filter(String);
      const alunos = lista.length ? lista : Object.keys(uniS);
      const quem = 'MSA — aula de grupo (' + alunos.map(nomeAluno).join(', ') + ')';
      if (!r.fase_de && !r.fase_ate && !r.pagina1 && !r.pagina2) {
        L('ok', pre + quem + ': sem conteúdo, só presença. A aula é aberta e a presença marcada, sem lançar lição.');
        return;
      }
      const cont = 'fases ' + r.fase_de + ' a ' + r.fase_ate + ', ' + pgLic(r) + (r.claves ? ', claves ' + r.claves.split(',').join('/') : '');
      const partes = [];
      Object.keys(turmasU).forEach(function (t) {
        const g = turmasU[t], nesta = alunos.filter(function (id) { return g.ids.indexOf(id) >= 0; });
        if (!nesta.length) return;
        if (nesta.length === g.ids.length) partes.push('turma ' + g.t.nome_turma + ': lição em grupo na aula');
        else partes.push('turma ' + g.t.nome_turma + ': só parte dos presentes é deste grupo (' + nesta.map(nomeAluno).join(', ') + '), então vai como individual dentro da aula');
      });
      const sem = alunos.filter(function (id) { return !(msaPorId[id] && msaPorId[id].id_turma); });
      if (sem.length) partes.push(sem.map(nomeAluno).join(', ') + ' (sem turma): individual direta');
      L(partes.length ? 'ok' : 'erro', pre + quem + ' — ' + cont + (partes.length ? ' → ' + partes.join('; ') + '.' : ': nenhum aluno do grupo foi encontrado.'));
    });
    meus.filter(function (r) { return r.tipo === 'msa_ind'; }).forEach(function (r) {
      const o = msaPorId[r.id_membro];
      const d = r.nome_aluno + ': fases ' + r.fase_de + ' a ' + r.fase_ate + ', ' + pgLic(r) + (r.claves ? ', claves ' + r.claves.split(',').join('/') : '');
      if (o && o.id_turma) L('ok', pre + 'MSA — ' + d + ' será lançada como individual dentro da aula da turma ' + o.nome_turma + '.');
      else L('ok', pre + 'MSA — ' + d + ' será lançada direto, como individual, pois ele não tem turma.');
    });

    // hinos, escalas e provas: lançamento direto, individual
    meus.filter(function (r) { return r.tipo === 'hino'; }).forEach(function (r) {
      L('ok', pre + 'Hinos — ' + r.nome_aluno + ': ' + String(r.hinos).split(',').map(textoHinoSim_).join(', ') + ' (lançamento individual direto).');
    });
    meus.filter(function (r) { return r.tipo === 'escala'; }).forEach(function (r) {
      L('ok', pre + 'Escalas — ' + r.nome_aluno + ': ' + String(r.escalas).split(',').map(function (i) { return nomeEsc[i] || i; }).join(', ') + ' (lançamento individual direto).');
    });
    meus.filter(function (r) { return r.tipo === 'prova'; }).forEach(function (r) {
      L('ok', pre + 'Prova — ' + r.nome_aluno + ': nota ' + r.nota + ', fases ' + r.fase_de + ' a ' + r.fase_ate + ' (lançamento individual direto).');
    });
  });

  const positivo = !linhas.some(function (x) { return x.nivel === 'erro'; });
  return {
    positivo: positivo, enviaTudo: enc, total: regs.length, linhas: linhas,
    resumo: positivo ? 'Simulação positiva: nada impede o envio destes ' + regs.length + ' registro(s).' : 'Simulação negativa: veja os motivos abaixo antes de enviar.'
  };
}
