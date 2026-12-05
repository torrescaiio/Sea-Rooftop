import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { BarChart3, RefreshCw, Link2, Copy, Check, Download, ChevronDown, ChevronUp, TrendingUp, TrendingDown, Minus, AlertCircle, CheckCircle2 } from "lucide-react";
import { appDb } from "../firebase";
import { useAuth } from "../context/AuthContext";
import MetasVendas from "./MetasVendas";
import {
  RegistroVendas, Periodo, Resumo, COL_GARCOM, COL_PERIODO, ORIGEM_SOFTCOM, CATEGORIAS, FORA_DO_RANKING,
  resumir, salvarPacoteSoftcom, importarPlanilhaAntiga, brl, brl0, pct, nomeMes, periodoAnterior,
} from "../vendasUtils";

// Cores dos gráficos (validadas contra o fundo escuro do app)
const AZUL = "#338ced";
const AZUL_ESCURO = "#1b64be";
const VERMELHO = "#eb6263";
const NEUTRO = "#2a3344";
const GRADE = "#1e293b";

const card = "bg-slate-900/60 border border-slate-800 rounded-2xl p-4 sm:p-5";
const btnPrim = "inline-flex items-center justify-center gap-2 bg-cyan-600 hover:bg-cyan-500 text-white font-semibold text-sm px-4 py-2 rounded-lg transition cursor-pointer disabled:opacity-50";
const btnSec = "inline-flex items-center justify-center gap-2 bg-slate-800 hover:bg-slate-700 text-slate-200 border border-slate-700 font-medium text-sm px-3 py-2 rounded-lg transition cursor-pointer disabled:opacity-50";
const titulo = "text-sm font-bold text-white";
const sub = "text-[11px] text-slate-500";

const DIAS = ["Dom", "Seg", "Ter", "Qua", "Qui", "Sex", "Sáb"];

type Metrica = "participacao" | "porComanda";

// Mistura linear entre duas cores hex
const misturar = (a: string, b: string, t: number) => {
  const pa = [1, 3, 5].map(i => parseInt(a.slice(i, i + 2), 16));
  const pb = [1, 3, 5].map(i => parseInt(b.slice(i, i + 2), 16));
  return "#" + pa.map((x, i) => Math.round(x + (pb[i] - x) * t).toString(16).padStart(2, "0")).join("");
};
// Divergente: vermelho (abaixo da equipe) ← cinza → azul (acima da equipe)
const corDiferenca = (d: number) => {
  const t = Math.min(Math.abs(d) / 0.5, 1) * 0.85;
  if (Math.abs(d) < 0.05) return NEUTRO;
  return misturar(NEUTRO, d > 0 ? AZUL_ESCURO : VERMELHO, t);
};

function Variacao({ atual, anterior }: { atual: number; anterior?: number | null }) {
  if (anterior === undefined || anterior === null || !anterior) return null;
  const d = atual / anterior - 1;
  const Icone = Math.abs(d) < 0.005 ? Minus : d > 0 ? TrendingUp : TrendingDown;
  const cor = Math.abs(d) < 0.005 ? "text-slate-400" : d > 0 ? "text-emerald-400" : "text-rose-400";
  return (
    <span className={`inline-flex items-center gap-1 text-[11px] font-medium ${cor}`}>
      <Icone className="h-3 w-3" />{d > 0 ? "+" : ""}{pct(d, 1)}
    </span>
  );
}

function Kpi({ rotulo, valor, detalhe, atual, anterior }: { rotulo: string; valor: string; detalhe?: string; atual?: number | null; anterior?: number | null }) {
  return (
    <div className={card}>
      <p className="text-[10px] uppercase tracking-wider text-slate-500">{rotulo}</p>
      <p className="text-xl sm:text-2xl font-bold text-white mt-1">{valor}</p>
      <div className="flex items-center gap-2 mt-1 min-h-[16px]">
        {atual !== undefined && atual !== null && <Variacao atual={atual} anterior={anterior} />}
        {detalhe && <span className="text-[11px] text-slate-500">{detalhe}</span>}
      </div>
    </div>
  );
}

/** Barras horizontais simples (uma série) com valor ao lado. */
function Barras({ linhas, formatar, destaque }: { linhas: { rotulo: string; valor: number; dica?: string; referencia?: number }[]; formatar: (n: number) => string; destaque?: string }) {
  const max = Math.max(...linhas.map(l => Math.max(l.valor, l.referencia || 0)), 1);
  return (
    <div className="space-y-1.5">
      {linhas.map(l => (
        <div key={l.rotulo} className="flex items-center gap-2 group" title={l.dica || `${l.rotulo}: ${formatar(l.valor)}`}>
          <span className={`w-24 shrink-0 text-xs truncate ${l.rotulo === destaque ? "text-white font-semibold" : "text-slate-400"}`}>{l.rotulo}</span>
          <div className="relative flex-1 h-4">
            <div className="absolute inset-y-0 left-0 rounded-r group-hover:brightness-125 transition" style={{ width: `${(l.valor / max) * 100}%`, background: AZUL, minWidth: l.valor > 0 ? 2 : 0 }} />
            {l.referencia !== undefined && (
              <div className="absolute -top-0.5 -bottom-0.5 w-0.5 bg-slate-200" style={{ left: `calc(${(l.referencia / max) * 100}% - 1px)` }} />
            )}
          </div>
          <span className="w-20 shrink-0 text-right text-xs font-mono tabular-nums text-slate-300">{formatar(l.valor)}</span>
        </div>
      ))}
    </div>
  );
}

/** Colunas verticais (uma série), para meses, dias e horários. */
function Colunas({ dados, formatar, altura = 120 }: { dados: { rotulo: string; valor: number; dica: string; ativo?: boolean }[]; formatar: (n: number) => string; altura?: number }) {
  const max = Math.max(...dados.map(d => d.valor), 1);
  const maiorIdx = dados.reduce((m, d, i) => (d.valor > dados[m].valor ? i : m), 0);
  return (
    <div>
      <div className="flex items-end gap-[2px] border-b border-slate-700" style={{ height: altura }}>
        {dados.map((d, i) => (
          <div key={d.rotulo + i} className="flex-1 h-full flex flex-col justify-end items-center group cursor-default" title={d.dica}>
            {i === maiorIdx && d.valor > 0 && <span className="text-[10px] text-slate-300 font-mono mb-0.5 whitespace-nowrap">{formatar(d.valor)}</span>}
            <div className="w-full max-w-[36px] rounded-t group-hover:brightness-125 transition" style={{ height: `${(d.valor / max) * (altura - 16)}px`, background: d.ativo === false ? AZUL_ESCURO : AZUL, minHeight: d.valor > 0 ? 2 : 0 }} />
          </div>
        ))}
      </div>
      <div className="flex gap-[2px] mt-1">
        {dados.map((d, i) => <span key={d.rotulo + i} className="flex-1 text-center text-[10px] text-slate-500 truncate">{d.rotulo}</span>)}
      </div>
    </div>
  );
}

export default function RelatoriosVendasModule() {
  const { isAdmin } = useAuth();
  const [registros, setRegistros] = useState<RegistroVendas[]>([]);
  const [periodos, setPeriodos] = useState<Periodo[]>([]);
  const [carregando, setCarregando] = useState(true);
  const [erro, setErro] = useState<string | null>(null);
  const [periodo, setPeriodo] = useState<string>("");
  const [incluirCouvert, setIncluirCouvert] = useState(false);
  const [metrica, setMetrica] = useState<Metrica>("participacao");
  const [selecionado, setSelecionado] = useState<string>("");
  const [aviso, setAviso] = useState<{ tipo: "ok" | "erro" | "info"; texto: string } | null>(null);
  const [mostrarSync, setMostrarSync] = useState(false);
  const [copiado, setCopiado] = useState(false);
  const [importandoHistorico, setImportandoHistorico] = useState(false);
  const [mostrarTabela, setMostrarTabela] = useState(false);
  const linkFavorito = useRef<HTMLAnchorElement | null>(null);

  const carregar = useCallback(async (focar?: string) => {
    try {
      const [regs, pers] = await Promise.all([appDb.getAll(COL_GARCOM), appDb.getAll(COL_PERIODO)]);
      setRegistros(regs as RegistroVendas[]);
      setPeriodos(pers as Periodo[]);
      const lista = [...new Set((regs as RegistroVendas[]).map(r => r.periodo))].sort().reverse();
      setPeriodo(p => focar || (p && lista.includes(p) ? p : lista[0] || ""));
      setErro(null);
    } catch (e: any) {
      setErro("Não foi possível carregar as vendas. Verifique a conexão e tente de novo.");
    } finally {
      setCarregando(false);
    }
  }, []);

  useEffect(() => { carregar(); }, [carregar]);

  // ---- Recebe os dados enviados pelo favorito no Softcom ----
  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    if (params.get("importar") !== "softcom") return;
    const abridor = window.opener as Window | null;
    if (!abridor) {
      window.history.replaceState(null, "", window.location.pathname);
      setAviso({ tipo: "info", texto: "Para importar, use o favorito “Vendas → Command Center” com o Softcom aberto." });
      return;
    }
    let recebido = false;
    setAviso({ tipo: "info", texto: "Aguardando os dados do Softcom…" });
    const pronto = () => { if (!recebido) abridor.postMessage({ tipo: "cc-pronto" }, ORIGEM_SOFTCOM); };
    pronto();
    const timer = window.setInterval(pronto, 1000);
    const aoReceber = async (e: MessageEvent) => {
      if (e.origin !== ORIGEM_SOFTCOM || !e.data || e.data.tipo !== "softcom-vendas" || recebido) return;
      recebido = true;
      window.clearInterval(timer);
      const responder = (m: any) => (e.source as Window | null)?.postMessage({ tipo: "cc-recebido", ...m }, ORIGEM_SOFTCOM);
      if (!isAdmin) {
        setAviso({ tipo: "erro", texto: "Somente a gerência pode importar vendas do Softcom." });
        responder({ ok: false, erro: "usuário sem permissão de gerência no Command Center." });
        return;
      }
      setAviso({ tipo: "info", texto: "Salvando as vendas…" });
      try {
        const r = await salvarPacoteSoftcom(e.data);
        const resumo = `${nomeMes(r.periodo)} salvo: ${r.vendedores} vendedores, ${brl(r.total)}.`;
        setAviso({ tipo: "ok", texto: `${resumo} Dados importados do Softcom.` });
        responder({ ok: true, resumo });
        window.history.replaceState(null, "", window.location.pathname);
        await carregar(r.periodo);
      } catch (err: any) {
        const msg = err?.message || "erro ao salvar";
        setAviso({ tipo: "erro", texto: `Não foi possível salvar: ${msg}` });
        responder({ ok: false, erro: msg });
      }
    };
    window.addEventListener("message", aoReceber);
    return () => { window.clearInterval(timer); window.removeEventListener("message", aoReceber); };
  }, [isAdmin, carregar]);

  // ---- Favorito (bookmarklet) ----
  const codigoFavorito = useMemo(() => {
    const origem = window.location.origin;
    return `javascript:(function(){var s=document.createElement('script');s.src='${origem}/softcom-coletor.js?v='+Date.now();document.body.appendChild(s);})();`;
  }, []);
  useEffect(() => {
    // O React bloqueia "javascript:" no href; o link do favorito é definido direto no elemento
    if (linkFavorito.current) linkFavorito.current.setAttribute("href", codigoFavorito);
  }, [codigoFavorito, mostrarSync]);

  const copiarFavorito = async () => {
    try { await navigator.clipboard.writeText(codigoFavorito); setCopiado(true); setTimeout(() => setCopiado(false), 2000); } catch { /* sem área de transferência */ }
  };

  const importarHistorico = async () => {
    setImportandoHistorico(true);
    try {
      const meses = await importarPlanilhaAntiga(2026);
      setAviso({ tipo: "ok", texto: meses.length ? `Histórico importado: ${meses.map(m => nomeMes(m, true)).join(", ")}.` : "Nenhum mês novo na planilha antiga." });
      await carregar();
    } catch (e: any) {
      setAviso({ tipo: "erro", texto: e?.message || "Falha ao importar o histórico." });
    } finally {
      setImportandoHistorico(false);
    }
  };

  // ---- Dados do mês ----
  const listaPeriodos = useMemo(() => [...new Set(registros.map(r => r.periodo))].sort().reverse(), [registros]);
  const doMes = useMemo(() => registros.filter(r => r.periodo === periodo), [registros, periodo]);
  const doMesAnterior = useMemo(() => registros.filter(r => r.periodo === periodoAnterior(periodo)), [registros, periodo]);
  const infoPeriodo = periodos.find(p => p.periodo === periodo);

  const garcons = useMemo(() => doMes.filter(r => !FORA_DO_RANKING.has(r.vendedor)), [doMes]);
  const outros = useMemo(() => doMes.filter(r => FORA_DO_RANKING.has(r.vendedor)), [doMes]);
  const casa = useMemo(() => resumir(doMes, incluirCouvert, "Casa"), [doMes, incluirCouvert]);
  const casaAnterior = useMemo(() => (doMesAnterior.length ? resumir(doMesAnterior, incluirCouvert, "Casa") : null), [doMesAnterior, incluirCouvert]);
  const equipe = useMemo(() => resumir(garcons, incluirCouvert, "Equipe"), [garcons, incluirCouvert]);
  const resumos = useMemo(() => garcons.map(g => resumir([g], incluirCouvert)).sort((a, b) => b.faturamento - a.faturamento), [garcons, incluirCouvert]);
  const anteriores = useMemo(() => {
    const m = new Map<string, Resumo>();
    doMesAnterior.forEach(r => m.set(r.vendedor, resumir([r], incluirCouvert)));
    return m;
  }, [doMesAnterior, incluirCouvert]);
  const outrosTotal = useMemo(() => resumir(outros, incluirCouvert, "Outros"), [outros, incluirCouvert]);
  const temComandas = equipe.comandas !== null && equipe.comandas > 0;

  useEffect(() => {
    if (!resumos.length) return;
    if (!resumos.some(r => r.vendedor === selecionado)) setSelecionado(resumos[0].vendedor);
  }, [resumos, selecionado]);
  useEffect(() => { if (!temComandas && metrica === "porComanda") setMetrica("participacao"); }, [temComandas, metrica]);

  const categorias = useMemo(
    () => CATEGORIAS.filter(c => (equipe.porCategoria[c]?.valor || 0) > 0 && (incluirCouvert || c !== "Couvert")),
    [equipe, incluirCouvert]
  );
  const valorCelula = (r: Resumo, c: string) => {
    const v = r.porCategoria[c];
    if (metrica === "participacao") return r.faturamento ? (v?.valor || 0) / r.faturamento : 0;
    return r.comandas ? ((v?.quantidade || 0) / r.comandas) * 10 : 0;
  };
  const formatarCelula = (n: number) =>
    metrica === "participacao" ? pct(n, n < 0.1 ? 1 : 0) : n.toLocaleString("pt-BR", { maximumFractionDigits: 1, minimumFractionDigits: 1 });
  // Categoria com menos de 1% do faturamento da equipe: pouca venda para comparar, fica neutra
  const comparavel = (c: string) => (equipe.faturamento ? (equipe.porCategoria[c]?.valor || 0) / equipe.faturamento : 0) >= 0.01;

  const atual = resumos.find(r => r.vendedor === selecionado) || null;
  const evolucao = useMemo(() => {
    // Últimos 12 meses em sequência contínua (mês sem dados aparece vazio)
    if (!listaPeriodos.length) return [];
    const meses: string[] = [];
    for (let m = listaPeriodos[0]; meses.length < 12 && m >= listaPeriodos[listaPeriodos.length - 1]; m = periodoAnterior(m)) meses.unshift(m);
    return meses.map(m => {
      const regs = registros.filter(r => r.periodo === m && (selecionado ? r.vendedor === selecionado : !FORA_DO_RANKING.has(r.vendedor)));
      const res = resumir(regs, incluirCouvert);
      const dica = regs.length ? `${nomeMes(m)}: ${brl(res.faturamento)}` : `${nomeMes(m)}: sem dados importados`;
      return { rotulo: nomeMes(m, true), valor: res.faturamento, dica, ativo: m === periodo };
    });
  }, [listaPeriodos, registros, selecionado, incluirCouvert, periodo]);

  if (carregando) {
    return <div className="flex justify-center items-center h-48"><div className="h-8 w-8 border-t-2 border-r-2 border-cyan-400 rounded-full animate-spin" /></div>;
  }

  const coletado = infoPeriodo?.coletadoEm ? new Date(infoPeriodo.coletadoEm).toLocaleString("pt-BR", { day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" }) : "";
  const maxRanking = Math.max(...resumos.map(r => r.faturamento), 1);

  return (
    <div className="space-y-5 font-sans max-w-6xl">
      {/* Cabeçalho */}
      <div className="flex flex-col sm:flex-row sm:items-end sm:justify-between gap-3">
        <div>
          <h2 className="text-2xl font-bold tracking-tight text-white flex items-center gap-2">
            <BarChart3 className="h-6 w-6 text-cyan-400" /> Vendas
          </h2>
          <p className="text-sm text-slate-400">Desempenho por garçom e por grupo de produtos, a partir do Softcom.</p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {listaPeriodos.length > 0 && (
            <select value={periodo} onChange={e => setPeriodo(e.target.value)} className="bg-slate-950 border border-slate-800 rounded-lg px-3 py-2 text-sm text-slate-200 focus:outline-none focus:border-cyan-500/50">
              {listaPeriodos.map(p => <option key={p} value={p}>{nomeMes(p)}</option>)}
            </select>
          )}
          <label className="inline-flex items-center gap-2 text-sm text-slate-300 bg-slate-900/60 border border-slate-800 rounded-lg px-3 py-2 cursor-pointer select-none">
            <input type="checkbox" checked={incluirCouvert} onChange={e => setIncluirCouvert(e.target.checked)} className="accent-cyan-500" />
            Incluir couvert
          </label>
          {isAdmin && (
            <button onClick={() => setMostrarSync(v => !v)} className={btnSec}>
              <RefreshCw className="h-4 w-4" /> Sincronizar com o Softcom
            </button>
          )}
        </div>
      </div>

      {aviso && (
        <div className={`flex items-start gap-2 rounded-xl border px-4 py-3 text-sm ${aviso.tipo === "ok" ? "border-emerald-500/30 bg-emerald-500/10 text-emerald-200" : aviso.tipo === "erro" ? "border-rose-500/30 bg-rose-500/10 text-rose-200" : "border-cyan-500/30 bg-cyan-500/10 text-cyan-100"}`}>
          {aviso.tipo === "ok" ? <CheckCircle2 className="h-4 w-4 mt-0.5 shrink-0" /> : <AlertCircle className="h-4 w-4 mt-0.5 shrink-0" />}
          <span className="flex-1">{aviso.texto}</span>
          <button onClick={() => setAviso(null)} className="text-xs opacity-70 hover:opacity-100 cursor-pointer">Fechar</button>
        </div>
      )}
      {erro && <div className="rounded-xl border border-rose-500/30 bg-rose-500/10 text-rose-200 px-4 py-3 text-sm">{erro}</div>}

      {/* Sincronização */}
      {isAdmin && (mostrarSync || (!registros.length && !erro)) && (
        <div className={`${card} space-y-4`}>
          <div>
            <h3 className={titulo}>Sincronizar com o Softcom</h3>
            <p className="text-sm text-slate-400 mt-1">
              O favorito lê o relatório “Gerente de Vendas” de cada garçom, usando o login do Softcom que já está aberto no navegador, e entrega tudo ao Command Center. Nenhuma senha é guardada.
            </p>
          </div>
          <ol className="text-sm text-slate-300 space-y-2 list-decimal pl-5">
            <li>
              Arraste este botão para a barra de favoritos do Chrome (só na primeira vez):{" "}
              <a ref={linkFavorito} onClick={e => e.preventDefault()} className="inline-flex items-center gap-1.5 bg-cyan-600 text-white font-semibold text-xs px-3 py-1.5 rounded-lg cursor-grab ml-1" title="Arraste para a barra de favoritos">
                <Link2 className="h-3.5 w-3.5" /> Vendas → Command Center
              </a>
              <button onClick={copiarFavorito} className="ml-2 text-[11px] text-cyan-400 hover:underline cursor-pointer inline-flex items-center gap-1">
                {copiado ? <><Check className="h-3 w-3" /> Copiado</> : <><Copy className="h-3 w-3" /> copiar o código</>}
              </button>
            </li>
            <li>Abra o Softcom (searooftop.meusoftcom.com.br), já logado, em qualquer tela.</li>
            <li>Clique no favorito, escolha o mês e clique em “Coletar e enviar”. O Command Center abre numa aba nova e salva sozinho (leva cerca de 30 segundos).</li>
          </ol>
          <p className={sub}>Pode repetir o mesmo mês quantas vezes quiser: os dados do mês são substituídos pelos mais recentes. Se o navegador pedir, permita pop-ups do Softcom.</p>
          <div className="border-t border-slate-800 pt-3 flex flex-wrap items-center gap-3">
            <button onClick={importarHistorico} disabled={importandoHistorico} className={btnSec}>
              <Download className="h-4 w-4" /> {importandoHistorico ? "Importando…" : "Importar histórico da planilha antiga (jan a ago/2026)"}
            </button>
            <span className={sub}>Meses da planilha trazem só os itens vendidos (sem comandas). Meses que já vieram do Softcom não são alterados.</span>
          </div>
          {periodos.length > 0 && (
            <div className="flex flex-wrap gap-1.5">
              {[...periodos].sort((a, b) => b.periodo.localeCompare(a.periodo)).map(p => (
                <span key={p.id} className="text-[11px] px-2 py-1 rounded-md bg-slate-800 text-slate-300">
                  {nomeMes(p.periodo, true)} · {p.fonte === "softcom" ? "Softcom" : "planilha"}
                </span>
              ))}
            </div>
          )}
        </div>
      )}

      {!doMes.length ? (
        <div className={`${card} text-center py-10`}>
          <p className="text-slate-300 font-medium">Nenhuma venda importada ainda.</p>
          <p className="text-sm text-slate-500 mt-1">{isAdmin ? "Use “Sincronizar com o Softcom” para trazer o primeiro mês." : "Peça à gerência para sincronizar as vendas com o Softcom."}</p>
        </div>
      ) : (
        <>
          <p className="text-[11px] text-slate-500 -mt-2">
            {infoPeriodo?.fonte === "softcom" ? `Softcom · atualizado em ${coletado}` : "Planilha antiga · só itens vendidos, sem comandas"}
            {" · "}{incluirCouvert ? "valores com couvert" : `valores sem couvert (couvert do mês: ${brl0(casa.couvert)})`}
          </p>

          {/* KPIs da casa */}
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
            <Kpi rotulo="Faturamento" valor={brl0(casa.faturamento)} atual={casa.faturamento} anterior={casaAnterior?.faturamento} detalhe={casaAnterior ? `vs ${nomeMes(periodoAnterior(periodo), true)}` : undefined} />
            <Kpi rotulo="Comandas" valor={casa.comandas !== null ? casa.comandas.toLocaleString("pt-BR") : "—"} atual={casa.comandas} anterior={casaAnterior?.comandas} />
            <Kpi rotulo="Ticket médio por comanda" valor={casa.ticket !== null ? brl(casa.ticket) : "—"} atual={casa.ticket} anterior={casaAnterior?.ticket} />
            <Kpi rotulo="Itens por comanda" valor={casa.itensPorComanda !== null ? casa.itensPorComanda.toLocaleString("pt-BR", { maximumFractionDigits: 1 }) : "—"} atual={casa.itensPorComanda} anterior={casaAnterior?.itensPorComanda} />
          </div>

          {/* Ranking */}
          <div className={card}>
            <div className="flex items-baseline justify-between mb-3">
              <h3 className={titulo}>Ranking dos garçons</h3>
              <span className={sub}>clique num garçom para ver o detalhe</span>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-sm min-w-[560px]">
                <thead>
                  <tr className="text-[10px] uppercase tracking-wider text-slate-500 text-left">
                    <th className="font-medium pb-2 w-6">#</th>
                    <th className="font-medium pb-2">Garçom</th>
                    <th className="font-medium pb-2 w-[34%]">Faturamento</th>
                    <th className="font-medium pb-2 text-right">Comandas</th>
                    <th className="font-medium pb-2 text-right">Ticket</th>
                    <th className="font-medium pb-2 text-right">Itens/com.</th>
                    <th className="font-medium pb-2 text-right">vs mês ant.</th>
                  </tr>
                </thead>
                <tbody>
                  {resumos.map((r, i) => {
                    const ant = anteriores.get(r.vendedor);
                    const ativo = r.vendedor === selecionado;
                    return (
                      <tr key={r.vendedor} onClick={() => setSelecionado(r.vendedor)} className={`cursor-pointer border-t border-slate-800/70 ${ativo ? "bg-cyan-500/5" : "hover:bg-white/[0.02]"}`}>
                        <td className="py-2 text-slate-500 font-mono">{i + 1}</td>
                        <td className={`py-2 font-medium ${ativo ? "text-cyan-300" : "text-slate-200"}`}>{r.vendedor}</td>
                        <td className="py-2 pr-3">
                          <div className="flex items-center gap-2" title={`${r.vendedor}: ${brl(r.faturamento)} (${pct(r.faturamento / (equipe.faturamento || 1), 1)} da equipe)`}>
                            <div className="flex-1 h-3"><div className="h-full rounded-r" style={{ width: `${(r.faturamento / maxRanking) * 100}%`, background: AZUL }} /></div>
                            <span className="font-mono tabular-nums text-slate-200 text-xs w-20 text-right">{brl0(r.faturamento)}</span>
                          </div>
                        </td>
                        <td className="py-2 text-right font-mono tabular-nums text-slate-300">{r.comandas ?? "—"}</td>
                        <td className="py-2 text-right font-mono tabular-nums text-slate-300">{r.ticket !== null ? brl0(r.ticket) : "—"}</td>
                        <td className="py-2 text-right font-mono tabular-nums text-slate-300">{r.itensPorComanda !== null ? r.itensPorComanda.toLocaleString("pt-BR", { maximumFractionDigits: 1 }) : "—"}</td>
                        <td className="py-2 text-right">{ant ? <Variacao atual={r.faturamento} anterior={ant.faturamento} /> : <span className="text-slate-600 text-xs">—</span>}</td>
                      </tr>
                    );
                  })}
                  <tr className="border-t border-slate-700 text-slate-400">
                    <td />
                    <td className="py-2 font-semibold">Equipe</td>
                    <td className="py-2 pr-3 text-right font-mono tabular-nums text-xs">{brl0(equipe.faturamento)}</td>
                    <td className="py-2 text-right font-mono tabular-nums">{equipe.comandas ?? "—"}</td>
                    <td className="py-2 text-right font-mono tabular-nums">{equipe.ticket !== null ? brl0(equipe.ticket) : "—"}</td>
                    <td className="py-2 text-right font-mono tabular-nums">{equipe.itensPorComanda !== null ? equipe.itensPorComanda.toLocaleString("pt-BR", { maximumFractionDigits: 1 }) : "—"}</td>
                    <td />
                  </tr>
                </tbody>
              </table>
            </div>
            {outros.length > 0 && (
              <p className={`${sub} mt-2`}>
                Fora do ranking (caixa, recepção e gerência): {outros.map(o => `${o.vendedor} ${brl0(resumir([o], incluirCouvert).faturamento)}`).join(" · ")} · total {brl0(outrosTotal.faturamento)}.
              </p>
            )}
          </div>

          {/* Metas */}
          <MetasVendas registros={registros} podeEditar={isAdmin} />

          {/* Mix por categoria */}
          <div className={card}>
            <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2 mb-3">
              <div>
                <h3 className={titulo}>O que cada garçom vende</h3>
                <p className={sub}>
                  {metrica === "participacao" ? "Parte do faturamento de cada garçom em cada categoria." : "Itens vendidos a cada 10 comandas, por categoria."} A cor compara com a média da equipe (categorias com menos de 1% das vendas ficam em cinza).
                </p>
              </div>
              <div className="flex rounded-lg border border-slate-700 overflow-hidden text-xs shrink-0">
                <button onClick={() => setMetrica("participacao")} className={`px-3 py-1.5 cursor-pointer ${metrica === "participacao" ? "bg-slate-700 text-white" : "text-slate-400 hover:text-slate-200"}`}>% do faturamento</button>
                <button onClick={() => temComandas && setMetrica("porComanda")} disabled={!temComandas} className={`px-3 py-1.5 cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed ${metrica === "porComanda" ? "bg-slate-700 text-white" : "text-slate-400 hover:text-slate-200"}`}>Itens a cada 10 comandas</button>
              </div>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-xs border-separate" style={{ borderSpacing: 2 }}>
                <thead>
                  <tr>
                    <th className="text-left font-medium text-slate-500 pb-1 pr-2 sticky left-0 bg-slate-900">Garçom</th>
                    {categorias.map(c => <th key={c} className="font-medium text-slate-400 pb-1 px-1 whitespace-nowrap">{c}</th>)}
                  </tr>
                </thead>
                <tbody>
                  {resumos.map(r => (
                    <tr key={r.vendedor}>
                      <td className={`pr-2 py-0.5 whitespace-nowrap sticky left-0 bg-slate-900 ${r.vendedor === selecionado ? "text-cyan-300 font-semibold" : "text-slate-300"}`}>{r.vendedor}</td>
                      {categorias.map(c => {
                        const v = valorCelula(r, c), base = valorCelula(equipe, c);
                        const d = base && comparavel(c) ? v / base - 1 : 0;
                        return (
                          <td key={c} className="text-center rounded-md py-2 px-1 font-mono tabular-nums text-white"
                            style={{ background: corDiferenca(d) }}
                            title={`${r.vendedor} · ${c}: ${formatarCelula(v)} (equipe ${formatarCelula(base)}; ${d >= 0 ? "+" : ""}${pct(d)} vs equipe)`}>
                            {formatarCelula(v)}
                          </td>
                        );
                      })}
                    </tr>
                  ))}
                  <tr>
                    <td className="pr-2 pt-1.5 text-slate-500 font-semibold sticky left-0 bg-slate-900">Equipe</td>
                    {categorias.map(c => <td key={c} className="text-center pt-1.5 font-mono tabular-nums text-slate-400">{formatarCelula(valorCelula(equipe, c))}</td>)}
                  </tr>
                </tbody>
              </table>
            </div>
            <div className="flex items-center gap-3 mt-3 text-[11px] text-slate-400">
              <span>abaixo da equipe</span>
              <div className="flex h-2.5 w-40 rounded overflow-hidden">
                {[-0.5, -0.3, -0.15, 0, 0.15, 0.3, 0.5].map(d => <div key={d} className="flex-1" style={{ background: corDiferenca(d) }} />)}
              </div>
              <span>acima da equipe</span>
              <button onClick={() => setMostrarTabela(v => !v)} className="ml-auto text-cyan-400 hover:underline cursor-pointer inline-flex items-center gap-1">
                {mostrarTabela ? <ChevronUp className="h-3 w-3" /> : <ChevronDown className="h-3 w-3" />} valores em R$
              </button>
            </div>
            {mostrarTabela && (
              <div className="overflow-x-auto mt-3">
                <table className="w-full text-xs">
                  <thead><tr className="text-slate-500 text-left"><th className="font-medium py-1">Garçom</th>{categorias.map(c => <th key={c} className="font-medium py-1 text-right px-2 whitespace-nowrap">{c}</th>)}</tr></thead>
                  <tbody>
                    {[...resumos, equipe].map(r => (
                      <tr key={r.vendedor} className="border-t border-slate-800/70 text-slate-300">
                        <td className="py-1">{r.vendedor}</td>
                        {categorias.map(c => <td key={c} className="py-1 text-right px-2 font-mono tabular-nums">{brl0(r.porCategoria[c]?.valor || 0)}</td>)}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>

          {/* Detalhe do garçom */}
          {atual && (
            <div className={`${card} space-y-5`}>
              <div className="flex flex-wrap items-center gap-2">
                <h3 className="text-base font-bold text-white">{atual.vendedor}</h3>
                <span className={sub}>· {nomeMes(periodo)}</span>
                <div className="flex flex-wrap gap-1 ml-auto">
                  {resumos.map(r => (
                    <button key={r.vendedor} onClick={() => setSelecionado(r.vendedor)} className={`text-xs px-2.5 py-1 rounded-md cursor-pointer ${r.vendedor === selecionado ? "bg-cyan-600 text-white" : "bg-slate-800 text-slate-300 hover:bg-slate-700"}`}>{r.vendedor}</button>
                  ))}
                </div>
              </div>

              <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                <div><p className={sub}>Faturamento</p><p className="text-lg font-bold text-white">{brl0(atual.faturamento)}</p><p className={sub}>{pct(atual.faturamento / (equipe.faturamento || 1), 1)} da equipe</p></div>
                <div><p className={sub}>Ticket médio</p><p className="text-lg font-bold text-white">{atual.ticket !== null ? brl(atual.ticket) : "—"}</p><p className={sub}>equipe {equipe.ticket !== null ? brl(equipe.ticket) : "—"}</p></div>
                <div><p className={sub}>Itens por comanda</p><p className="text-lg font-bold text-white">{atual.itensPorComanda !== null ? atual.itensPorComanda.toLocaleString("pt-BR", { maximumFractionDigits: 1 }) : "—"}</p><p className={sub}>equipe {equipe.itensPorComanda !== null ? equipe.itensPorComanda.toLocaleString("pt-BR", { maximumFractionDigits: 1 }) : "—"}</p></div>
                <div><p className={sub}>Cancelamentos</p><p className="text-lg font-bold text-white">{brl(atual.canceladas)}</p><p className={sub}>{atual.comandas !== null ? `${atual.comandas} comandas no mês` : "sem dados de comandas"}</p></div>
              </div>

              <div className="grid lg:grid-cols-2 gap-6">
                <div>
                  <h4 className="text-xs font-semibold text-slate-300 mb-1">Categorias: {atual.vendedor} × equipe</h4>
                  <p className={`${sub} mb-2`}>Barra = % do faturamento de {atual.vendedor}; traço branco = média da equipe.</p>
                  <Barras
                    linhas={categorias.map(c => {
                      const v = atual.faturamento ? (atual.porCategoria[c]?.valor || 0) / atual.faturamento : 0;
                      const e = equipe.faturamento ? (equipe.porCategoria[c]?.valor || 0) / equipe.faturamento : 0;
                      return { rotulo: c, valor: v, referencia: e, dica: `${c}: ${pct(v, 1)} (equipe ${pct(e, 1)}) · ${brl(atual.porCategoria[c]?.valor || 0)}` };
                    })}
                    formatar={n => pct(n, 1)}
                  />
                </div>
                <div>
                  <h4 className="text-xs font-semibold text-slate-300 mb-2">Produtos mais vendidos</h4>
                  <table className="w-full text-xs">
                    <thead><tr className="text-slate-500 text-left"><th className="font-medium pb-1">Produto</th><th className="font-medium pb-1 text-right">Qtd</th><th className="font-medium pb-1 text-right">Valor</th></tr></thead>
                    <tbody>
                      {atual.produtos.slice(0, 10).map(p => (
                        <tr key={p.nome} className="border-t border-slate-800/70">
                          <td className="py-1 text-slate-200 truncate max-w-[220px]" title={`${p.nome} · ${p.grupo}`}>{p.nome}</td>
                          <td className="py-1 text-right font-mono tabular-nums text-slate-400">{p.quantidade.toLocaleString("pt-BR")}</td>
                          <td className="py-1 text-right font-mono tabular-nums text-slate-300">{brl0(p.valor)}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>

              {atual.comandas ? (
                <div className="grid lg:grid-cols-2 gap-6">
                  <div>
                    <h4 className="text-xs font-semibold text-slate-300 mb-1">Comandas por dia da semana</h4>
                    <p className={`${sub} mb-2`}>Vendas depois da meia-noite contam no dia anterior.</p>
                    <Colunas
                      dados={atual.porDiaSemana.map((d, i) => ({ rotulo: DIAS[i], valor: d.comandas, dica: `${DIAS[i]}: ${d.comandas} comandas · ${brl(d.valor)} · ticket ${d.comandas ? brl(d.valor / d.comandas) : "—"} (com couvert)` }))}
                      formatar={n => String(n)}
                    />
                  </div>
                  <div>
                    <h4 className="text-xs font-semibold text-slate-300 mb-1">Comandas por horário de fechamento</h4>
                    <p className={`${sub} mb-2`}>Hora em que a venda foi registrada no Softcom.</p>
                    <Colunas
                      dados={[...Array(24).keys()].map(h => (h + 12) % 24).filter(h => h >= 12 || h <= 3).map(h => ({ rotulo: `${h}h`, valor: atual.porHora[h].comandas, dica: `${h}h: ${atual.porHora[h].comandas} comandas · ${brl(atual.porHora[h].valor)}` }))}
                      formatar={n => String(n)}
                    />
                  </div>
                </div>
              ) : null}
            </div>
          )}

          {/* Evolução */}
          {evolucao.length > 1 && (
            <div className={card}>
              <h3 className={titulo}>Evolução mensal · {selecionado || "Equipe"}</h3>
              <p className={`${sub} mb-3`}>Faturamento {incluirCouvert ? "com" : "sem"} couvert, mês a mês. O mês selecionado fica em destaque.</p>
              <Colunas dados={evolucao} formatar={brl0} altura={140} />
            </div>
          )}
        </>
      )}
    </div>
  );
}
