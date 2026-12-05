/*
 * Coletor de vendas do Softcom para o Command Center do Sea Rooftop.
 *
 * Roda dentro da página do Softcom (searooftop.meusoftcom.com.br), carregado
 * pelo favorito "Vendas → Command Center". Usa o login que já está aberto no
 * Softcom para ler o relatório "Gerente de Vendas" de cada garçom e entrega
 * os dados ao Command Center por window.postMessage (nada passa por servidor).
 */
(function () {
  "use strict";
  var SOFTCOM = "https://searooftop.meusoftcom.com.br";
  var scriptAtual = document.currentScript && document.currentScript.src;
  var DESTINO = scriptAtual ? new URL(scriptAtual).origin : "https://searooftop.netlify.app";

  var CAMPOS = ["tipo", "data", "classificacao", "tipo_cliente_id", "auto_tipo_cliente_id", "cliente_id", "auto_cliente_id",
    "bairro_id", "auto_bairro_id", "cidade_uf", "cidade_id", "auto_cidade_id", "vendedor_id", "auto_vendedor_id",
    "indicador_id", "auto_indicador_id", "produto_id", "auto_produto_id", "servico_id", "auto_servico_id", "turno",
    "origem_venda", "auto_origem_venda", "atendente_id", "auto_atendente_id", "empresa_id[]", "fabricante_id",
    "auto_fabricante_id", "fornecedor_id", "auto_fornecedor_id", "situacao", "page"];

  var num = function (s) {
    var t = String(s || "").replace(/[^\d,.\-]/g, "");
    if (!t) return 0;
    var n = Number(t.replace(/\./g, "").replace(",", "."));
    return isFinite(n) ? n : 0;
  };
  var totalDe = function (totais, rotulo) {
    // "Quantidade de Registros 155" | "Valor Venda (R$) 28.634,38": compara o rótulo inteiro
    for (var i = 0; i < totais.length; i++) {
      var m = /^(.*?)\s*(-?[\d.]+(?:,\d+)?)$/.exec(totais[i]);
      if (m && m[1].replace("(R$)", "").trim() === rotulo) return num(m[2]);
    }
    return 0;
  };

  var ler = async function (tipo, extra) {
    var v = Object.assign({ tipo: tipo, classificacao: "codigo", "empresa_id[]": "1" }, extra);
    var p = new URLSearchParams();
    CAMPOS.forEach(function (c) { p.append(c, v[c] == null ? "" : v[c]); });
    var r = await fetch("/relatorio/gerente-vendas?" + p.toString(), { credentials: "include", headers: { "X-Requested-With": "XMLHttpRequest" } });
    if (r.status === 401 || r.status === 419 || r.redirected) throw new Error("O login do Softcom expirou. Entre de novo no Softcom e repita.");
    if (!r.ok) throw new Error("O Softcom respondeu com erro " + r.status + " no relatório " + tipo + ".");
    var d = new DOMParser().parseFromString(await r.text(), "text/html");
    var linhas = Array.prototype.map.call(d.querySelectorAll("table tr"), function (tr) {
      return Array.prototype.map.call(tr.children, function (c) { return c.textContent.replace(/\s+/g, " ").trim(); });
    });
    var totais = Array.prototype.map.call(d.querySelectorAll(".gerente-venda-grand-totals-inner h5, .gerente-venda-grand-totals-block h5"), function (h) {
      return h.textContent.replace(/\s+/g, " ").trim();
    });
    return { linhas: linhas, totais: totais };
  };

  var idDoVendedor = async function (nome) {
    var meta = document.querySelector('meta[name="csrf-token"]');
    var r = await fetch("/softcomtecnologia/autocomplete", {
      method: "POST", credentials: "include",
      headers: { "X-CSRF-TOKEN": meta ? meta.content : "", "X-Requested-With": "XMLHttpRequest", "Content-Type": "application/x-www-form-urlencoded; charset=UTF-8" },
      body: new URLSearchParams({ q: nome, t: "funcionario", value: "id", label: "nome" }),
    });
    if (!r.ok) return null;
    var j = await r.json();
    var lista = (j && j.data && j.data.results) || [];
    for (var i = 0; i < lista.length; i++) if (lista[i].nome === nome) return lista[i].id;
    return null;
  };

  // "04/11/2026 21:44" -> { data: "2026-11-04", hora: "21:44" }
  var dataHora = function (s) {
    var m = /(\d{2})\/(\d{2})\/(\d{4})\s+(\d{2}:\d{2})/.exec(s || "");
    return m ? { data: m[3] + "-" + m[2] + "-" + m[1], hora: m[4] } : { data: "", hora: "" };
  };

  var coletar = async function (ano, mes, progresso) {
    progresso = progresso || function () {};
    var mm = String(mes).padStart(2, "0");
    var ultimo = new Date(ano, mes, 0).getDate();
    var data = "01/" + mm + "/" + ano + " 00:00:00 - " + ultimo + "/" + mm + "/" + ano + " 23:59:59";

    progresso("Lendo a lista de garçons…");
    var porVendedor = await ler("VENDEDOR", { data: data, classificacao: "valor_venda" });
    var nomes = porVendedor.linhas.slice(1).map(function (l) { return l[0]; }).filter(Boolean);
    if (!nomes.length) throw new Error("Nenhuma venda encontrada em " + mm + "/" + ano + ".");

    var garcons = [];
    for (var g = 0; g < nomes.length; g++) {
      var nome = nomes[g];
      progresso("Garçom " + (g + 1) + " de " + nomes.length + ": " + nome);
      var id = await idDoVendedor(nome);
      if (!id) throw new Error("Não achei o cadastro de " + nome + " no Softcom.");

      var prod = await ler("PRODUTO", { data: data, vendedor_id: String(id) });
      var itens = prod.linhas.slice(1).filter(function (l) { return l.length >= 10 && /^\d+$/.test(l[0]); }).map(function (l) {
        return { codigo: l[0], nome: l[1], grupo: l[2] || "SEM GRUPO", quantidade: num(l[6]), valor: num(l[7]), lucro: num(l[8]) };
      });

      var vistas = {}, vendas = [], pagina = 1, registros = 0;
      do {
        var v = await ler("VENDA", { data: data, vendedor_id: String(id), page: String(pagina) });
        registros = totalDe(v.totais, "Quantidade de Registros");
        var novas = 0;
        v.linhas.slice(1).filter(function (l) { return l.length >= 7 && /^\d+$/.test(l[0]); }).forEach(function (l) {
          if (vistas[l[0]]) return;
          vistas[l[0]] = 1; novas++;
          var dh = dataHora(l[1]);
          vendas.push({ codigo: l[0], data: dh.data, hora: dh.hora, quantidade: num(l[4]), valor: num(l[5]), situacao: l[6] });
        });
        pagina++;
        if (!novas) break;
      } while (vendas.length < registros && pagina <= 80);

      garcons.push({
        id: String(id), nome: nome,
        total: totalDe(prod.totais, "Valor Venda"),
        quantidade: totalDe(prod.totais, "Quantidade"),
        canceladas: totalDe(prod.totais, "Vendas Canceladas"),
        registrosSoftcom: registros,
        itens: itens, vendas: vendas,
      });
    }
    return {
      tipo: "softcom-vendas", versao: 1, periodo: ano + "-" + mm,
      totalCasa: totalDe(porVendedor.totais, "Valor Venda"),
      coletadoEm: new Date().toISOString(), garcons: garcons,
    };
  };

  window.SeaColetor = { coletar: coletar, destino: DESTINO };

  if (location.origin !== SOFTCOM) {
    alert("Abra o Softcom (searooftop.meusoftcom.com.br) e clique no favorito de novo.");
    return;
  }
  if (document.getElementById("sea-coletor")) return;

  // ---- Painel na tela do Softcom ----
  var agora = new Date();
  var opcoes = "";
  for (var i = 0; i < 13; i++) {
    var d = new Date(agora.getFullYear(), agora.getMonth() - i, 1);
    var rotulo = d.toLocaleDateString("pt-BR", { month: "long", year: "numeric" });
    opcoes += '<option value="' + d.getFullYear() + "-" + (d.getMonth() + 1) + '"' + (i === 1 && agora.getDate() <= 10 ? " selected" : i === 0 && agora.getDate() > 10 ? " selected" : "") + ">" +
      rotulo.charAt(0).toUpperCase() + rotulo.slice(1) + (i === 0 ? " (parcial)" : "") + "</option>";
  }
  var caixa = document.createElement("div");
  caixa.id = "sea-coletor";
  caixa.setAttribute("style", "position:fixed;top:16px;right:16px;z-index:2147483647;width:320px;background:#0f172a;color:#e2e8f0;" +
    "font:14px/1.45 system-ui,-apple-system,'Segoe UI',sans-serif;border:1px solid #334155;border-radius:14px;box-shadow:0 20px 50px rgba(0,0,0,.45);padding:16px");
  caixa.innerHTML =
    '<div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:10px">' +
    '<strong style="font-size:15px;color:#fff">Vendas → Command Center</strong>' +
    '<button id="sea-fechar" style="background:none;border:0;color:#94a3b8;font-size:20px;cursor:pointer;line-height:1">×</button></div>' +
    '<label style="font-size:12px;color:#94a3b8;display:block;margin-bottom:4px">Mês</label>' +
    '<select id="sea-mes" style="width:100%;padding:8px;border-radius:8px;background:#020617;color:#e2e8f0;border:1px solid #334155;margin-bottom:12px">' + opcoes + "</select>" +
    '<button id="sea-enviar" style="width:100%;padding:10px;border-radius:8px;border:0;background:#0891b2;color:#fff;font-weight:600;cursor:pointer">Coletar e enviar</button>' +
    '<div id="sea-status" style="margin-top:12px;font-size:13px;color:#cbd5e1;min-height:20px"></div>' +
    '<div id="sea-extra" style="margin-top:8px"></div>';
  document.body.appendChild(caixa);

  var $ = function (id) { return document.getElementById(id); };
  var status = function (t, cor) { $("sea-status").style.color = cor || "#cbd5e1"; $("sea-status").textContent = t; };
  var ocupado = false, janela = null, alvo = null, pacote = null;

  $("sea-fechar").onclick = function () { window.removeEventListener("message", aoReceber); caixa.remove(); };

  var entregar = function () {
    if (!pacote || !alvo) return;
    alvo.postMessage(pacote, DESTINO);
    status("Dados entregues. Aguardando o Command Center salvar…");
  };

  var aoReceber = function (e) {
    if (e.origin !== DESTINO || !e.data || typeof e.data !== "object") return;
    if (e.data.tipo === "cc-pronto") { alvo = e.source; entregar(); }
    if (e.data.tipo === "cc-recebido") {
      ocupado = false; pacote = null;
      $("sea-enviar").disabled = false;
      if (e.data.ok) status("Pronto! " + e.data.resumo, "#4ade80");
      else status("O Command Center recusou os dados: " + (e.data.erro || "erro desconhecido"), "#f87171");
    }
  };
  window.addEventListener("message", aoReceber);

  var abrirCommandCenter = function () {
    janela = window.open(DESTINO + "/?importar=softcom", "sea_command_center_vendas");
    return !!janela;
  };

  $("sea-enviar").onclick = async function () {
    if (ocupado) return;
    ocupado = true; alvo = null; pacote = null;
    $("sea-enviar").disabled = true;
    $("sea-extra").innerHTML = "";
    // Abre a aba já no clique (senão o navegador bloqueia o pop-up)
    var abriu = abrirCommandCenter();
    var partes = $("sea-mes").value.split("-");
    try {
      pacote = await coletar(Number(partes[0]), Number(partes[1]), status);
      var n = pacote.garcons.length;
      var total = pacote.garcons.reduce(function (s, g) { return s + g.total; }, 0);
      status("Coletado: " + n + " garçons, " + total.toLocaleString("pt-BR", { style: "currency", currency: "BRL" }) + ". Enviando…");
      if (alvo) entregar();
      if (!abriu) {
        status("O navegador bloqueou a nova aba. Clique no botão abaixo.", "#fbbf24");
        $("sea-extra").innerHTML = '<button id="sea-abrir" style="width:100%;padding:8px;border-radius:8px;border:1px solid #334155;background:#1e293b;color:#e2e8f0;cursor:pointer">Abrir o Command Center</button>';
        $("sea-abrir").onclick = function () { if (abrirCommandCenter()) status("Aguardando o Command Center…"); };
      }
    } catch (err) {
      ocupado = false;
      $("sea-enviar").disabled = false;
      status(err && err.message ? err.message : String(err), "#f87171");
    }
  };
})();
