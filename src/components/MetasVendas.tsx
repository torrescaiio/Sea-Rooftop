import React, { useEffect, useMemo, useState } from "react";
import { Target, Save, Check, Trophy } from "lucide-react";
import { appDb } from "../firebase";
import { RegistroVendas, FORA_DO_RANKING, resumir, brl0, pct, nomeMes } from "../vendasUtils";

const COL_METAS = "metas_vendas";
const AZUL = "#338ced";
const VERDE = "#0aac23";

/**
 * Famílias de itens que não "se vendem sozinhos" e dependem da sugestão do garçom.
 * Happy hour fica fora: é promoção, não esforço de venda.
 */
const FAMILIAS = [
  { id: "sobremesas", nome: "Sobremesas", teste: (g: string) => /^SOBREMESA/.test(g), padrao: true },
  { id: "drinks", nome: "Drinks", teste: (g: string) => /^DRINK/.test(g), padrao: true },
  { id: "licores", nome: "Licores", teste: (g: string) => /^LICOR/.test(g), padrao: true },
  { id: "doses", nome: "Doses e destilados", teste: (g: string) => /^(DOSE|WHISK|VODKA|GIN|CACHA|TEQUILA|RUM)/.test(g), padrao: false },
  { id: "vinhos", nome: "Vinhos e espumantes", teste: (g: string) => /VINHO|ESPUMANTE/.test(g), padrao: false },
] as const;
type FamiliaId = typeof FAMILIAS[number]["id"];

interface MetaFamilia { familia: FamiliaId; base: number; meta: number; precoMedio: number }
interface MetaSalva { id: string; periodo: string; tipo?: string; crescimento: number; metas: MetaFamilia[] }

const periodoDe = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}`;
const proximoPeriodo = (p: string) => { const [a, m] = p.split("-").map(Number); return periodoDe(new Date(a, m, 1)); };
const mediana = (v: number[]) => { const s = [...v].sort((a, b) => a - b); const m = Math.floor(s.length / 2); return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2; };
const arredondar = (n: number) => (n < 20 ? Math.ceil(n) : n < 100 ? Math.ceil(n / 5) * 5 : Math.ceil(n / 10) * 10);
const semAcento = (s: string) => s.normalize("NFD").replace(/[̀-ͯ]/g, "").toUpperCase();
const nomeFamilia = (id: FamiliaId) => FAMILIAS.find(f => f.id === id)!.nome;

/** Quantidade e valor vendidos de uma família num conjunto de registros. */
function contar(regs: RegistroVendas[], id: FamiliaId) {
  const f = FAMILIAS.find(x => x.id === id)!;
  let quantidade = 0, valor = 0;
  regs.forEach(r => (r.itens || []).forEach(i => { if (f.teste(semAcento(i.grupo || ""))) { quantidade += i.quantidade; valor += i.valor; } }));
  return { quantidade, valor };
}

/**
 * Meses que servem de base para cada garçom: os 3 últimos com vendas, ignorando meses
 * muito abaixo do normal da pessoa (férias, afastamento).
 */
function mesesBase(registros: RegistroVendas[], alvo: string) {
  const anteriores = [...new Set(registros.map(r => r.periodo))].filter(p => p < alvo).sort().reverse();
  const recentes = new Set(anteriores.slice(0, 6));
  const nomes = [...new Set(registros.filter(r => recentes.has(r.periodo) && !FORA_DO_RANKING.has(r.vendedor)).map(r => r.vendedor))];
  const base = new Map<string, string[]>();
  nomes.forEach(vendedor => {
    const porMes = anteriores
      .map(p => ({ p, v: resumir(registros.filter(r => r.periodo === p && r.vendedor === vendedor), false).faturamento }))
      .filter(x => x.v > 0);
    const normal = mediana(porMes.slice(0, 6).map(x => x.v));
    const validos = porMes.filter(x => x.v >= normal * 0.6).slice(0, 3).map(x => x.p);
    if (validos.length) base.set(vendedor, validos);
  });
  return base;
}

/** Sugestão: média mensal por garçom em cada família, mais o crescimento escolhido. A mesma meta vale para todos. */
function sugerir(registros: RegistroVendas[], base: Map<string, string[]>, crescimento: number): MetaFamilia[] {
  return FAMILIAS.map(f => {
    let somaMedias = 0, qtd = 0, val = 0;
    base.forEach((meses, vendedor) => {
      const c = contar(registros.filter(r => r.vendedor === vendedor && meses.includes(r.periodo)), f.id);
      somaMedias += c.quantidade / meses.length; qtd += c.quantidade; val += c.valor;
    });
    const media = base.size ? somaMedias / base.size : 0;
    return { familia: f.id, base: media, meta: Math.max(1, arredondar(media * (1 + crescimento / 100))), precoMedio: qtd ? val / qtd : 0 };
  });
}

export default function MetasVendas({ registros, podeEditar }: { registros: RegistroVendas[]; podeEditar: boolean }) {
  const [salvas, setSalvas] = useState<MetaSalva[]>([]);
  const ultimoComDados = useMemo(() => [...new Set(registros.map(r => r.periodo))].sort().pop() || periodoDe(new Date()), [registros]);
  const opcoes = useMemo(() => {
    const s = new Set<string>([periodoDe(new Date()), ultimoComDados, proximoPeriodo(ultimoComDados), ...salvas.map(m => m.periodo)]);
    return [...s].sort().reverse();
  }, [ultimoComDados, salvas]);
  const [alvo, setAlvo] = useState(periodoDe(new Date()));
  const [crescimento, setCrescimento] = useState(30);
  const [ativas, setAtivas] = useState<Set<FamiliaId>>(new Set(FAMILIAS.filter(f => f.padrao).map(f => f.id)));
  const [ajustes, setAjustes] = useState<Record<string, string>>({});
  const [editando, setEditando] = useState(false);
  const [salvando, setSalvando] = useState(false);
  const [salvo, setSalvo] = useState(false);

  useEffect(() => {
    appDb.getAll(COL_METAS).then(l => setSalvas((l as MetaSalva[]).filter(m => m.tipo === "itens"))).catch(() => {});
  }, []);

  const metaSalva = salvas.find(m => m.periodo === alvo) || null;
  useEffect(() => {
    setAjustes({});
    setEditando(!metaSalva);
    if (metaSalva) {
      setCrescimento(metaSalva.crescimento);
      setAtivas(new Set(metaSalva.metas.map(m => m.familia)));
    }
  }, [alvo, metaSalva?.id]);

  const base = useMemo(() => mesesBase(registros, alvo), [registros, alvo]);
  const sugestao = useMemo(() => sugerir(registros, base, crescimento), [registros, base, crescimento]);

  const metas: MetaFamilia[] = editando || !metaSalva
    ? sugestao.filter(s => ativas.has(s.familia)).map(s => {
        const v = Number(String(ajustes[s.familia] ?? "").replace(",", "."));
        return ajustes[s.familia] !== undefined && isFinite(v) && v > 0 ? { ...s, meta: Math.round(v) } : s;
      })
    : metaSalva.metas;

  // Garçons acompanhados: quem está na base de cálculo ou já vendeu no mês da meta
  const doAlvo = registros.filter(r => r.periodo === alvo && !FORA_DO_RANKING.has(r.vendedor));
  const garcons = [...new Set([...base.keys(), ...doAlvo.map(r => r.vendedor)])].sort();

  const [ano, mes] = alvo.split("-").map(Number);
  const diasNoMes = new Date(ano, mes, 0).getDate();
  const ultimoDia = doAlvo.flatMap(r => r.vendas || []).reduce((max, v) => {
    const h = Number((v.hora || "00").slice(0, 2));
    const [a, m, d] = v.data.split("-").map(Number);
    const dia = new Date(a, m - 1, d - (h < 6 ? 1 : 0));
    return periodoDe(dia) === alvo ? Math.max(max, dia.getDate()) : max;
  }, 0);
  const mesFechado = alvo < periodoDe(new Date());
  const fracao = mesFechado ? 1 : ultimoDia / diasNoMes;
  const parcial = doAlvo.length > 0 && fracao > 0 && fracao < 1;

  // Ganho estimado se cada garçom passar da média atual para a meta
  const ganhoPorGarcom = metas.reduce((s, m) => s + Math.max(0, m.meta - m.base) * m.precoMedio, 0);
  const ganhoEquipe = ganhoPorGarcom * Math.max(base.size, 1);

  const salvar = async () => {
    setSalvando(true);
    try {
      const agora = new Date().toISOString();
      await appDb.set(COL_METAS, alvo, {
        periodo: alvo, tipo: "itens", crescimento, metas,
        atualizadoEm: agora, createdAt: (metaSalva as any)?.createdAt || agora,
      });
      const l = await appDb.getAll(COL_METAS);
      setSalvas((l as MetaSalva[]).filter(m => m.tipo === "itens"));
      setEditando(false);
      setSalvo(true); setTimeout(() => setSalvo(false), 2500);
    } finally { setSalvando(false); }
  };

  const alternar = (id: FamiliaId) => setAtivas(a => { const n = new Set(a); n.has(id) ? n.delete(id) : n.add(id); return n; });

  return (
    <div className="bg-slate-900/60 border border-slate-800 rounded-2xl p-4 sm:p-5">
      <div className="flex flex-col sm:flex-row sm:items-start sm:justify-between gap-3 mb-4">
        <div>
          <h3 className="text-sm font-bold text-white flex items-center gap-2"><Target className="h-4 w-4 text-cyan-400" /> Metas de venda sugestiva</h3>
          <p className="text-[11px] text-slate-500 mt-1 max-w-2xl">
            Uma meta única, igual para todos os garçons, em quantidade de itens que dependem da sugestão de quem atende.
            Happy hour não conta.
          </p>
        </div>
        <select value={alvo} onChange={e => setAlvo(e.target.value)} className="bg-slate-950 border border-slate-800 rounded-lg px-3 py-2 text-sm text-slate-200 shrink-0">
          {opcoes.map(p => <option key={p} value={p}>Meta de {nomeMes(p).toLowerCase()}</option>)}
        </select>
      </div>

      {editando && podeEditar && (
        <div className="space-y-3 mb-4 bg-slate-950/60 border border-slate-800 rounded-xl px-3 py-3">
          <div className="flex flex-wrap items-center gap-2">
            <span className="text-sm text-slate-300 mr-1">Itens com meta</span>
            {FAMILIAS.map(f => (
              <button key={f.id} onClick={() => alternar(f.id)}
                className={`px-3 py-1.5 rounded-lg text-xs font-medium cursor-pointer border ${ativas.has(f.id) ? "bg-cyan-600 border-cyan-600 text-white" : "border-slate-700 text-slate-400 hover:bg-slate-800"}`}>
                {f.nome}
              </button>
            ))}
          </div>
          <div className="flex flex-wrap items-center gap-3">
            <span className="text-sm text-slate-300">Crescimento sobre a média da equipe</span>
            <div className="flex rounded-lg border border-slate-700 overflow-hidden text-xs">
              {[10, 20, 30, 50, 100].map(c => (
                <button key={c} onClick={() => { setCrescimento(c); setAjustes({}); }} className={`px-3 py-1.5 cursor-pointer ${crescimento === c ? "bg-cyan-600 text-white" : "text-slate-300 hover:bg-slate-800"}`}>+{c}%</button>
              ))}
            </div>
          </div>
          <p className="text-[11px] text-slate-500">
            Média: quanto cada garçom vendeu por mês, em média, nos 3 últimos meses normais ({[...new Set([...base.values()].flat())].sort().map(p => nomeMes(p, true)).join(", ") || "sem histórico"}).
            Dá para ajustar qualquer meta antes de salvar.
          </p>
        </div>
      )}

      {!metas.length ? (
        <p className="text-sm text-slate-500">{base.size ? "Escolha ao menos um tipo de item." : "Sem histórico de vendas suficiente para sugerir metas."}</p>
      ) : (
        <>
          {/* Metas da equipe */}
          <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-2 mb-4">
            {metas.map(m => (
              <div key={m.familia} className="bg-slate-950/60 border border-slate-800 rounded-xl px-3 py-2.5">
                <p className="text-[11px] text-slate-400">{nomeFamilia(m.familia)}</p>
                {editando && podeEditar ? (
                  <input inputMode="numeric" value={ajustes[m.familia] ?? String(m.meta)} onChange={e => setAjustes(a => ({ ...a, [m.familia]: e.target.value }))}
                    className="mt-1 w-20 bg-slate-950 border border-slate-700 rounded-md px-2 py-1 text-lg font-bold font-mono text-white focus:outline-none focus:border-cyan-500/60" />
                ) : <p className="text-2xl font-bold text-white font-mono tabular-nums">{m.meta}</p>}
                <p className="text-[11px] text-slate-500 mt-0.5">por garçom · média {m.base.toLocaleString("pt-BR", { maximumFractionDigits: 1 })}</p>
              </div>
            ))}
          </div>

          {ganhoEquipe > 0 && (
            <p className="text-xs text-slate-400 mb-4">
              Se todos os {base.size} garçons baterem as metas, o faturamento sobe cerca de <span className="text-emerald-400 font-semibold">{brl0(ganhoEquipe)}</span> no mês
              (preço médio de cada item vendido nos meses de base).
            </p>
          )}

          {/* Acompanhamento por garçom */}
          {doAlvo.length === 0 ? (
            <p className="text-xs text-slate-600">O acompanhamento aparece quando as vendas de {nomeMes(alvo).toLowerCase()} forem coletadas no Softcom.</p>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-sm" style={{ minWidth: 160 + metas.length * 130 }}>
                <thead>
                  <tr className="text-[10px] uppercase tracking-wider text-slate-500 text-left">
                    <th className="font-medium pb-2">Garçom</th>
                    {metas.map(m => <th key={m.familia} className="font-medium pb-2 px-2">{nomeFamilia(m.familia)} <span className="normal-case text-slate-600">/ {m.meta}</span></th>)}
                    <th className="font-medium pb-2 text-right">Metas batidas</th>
                  </tr>
                </thead>
                <tbody>
                  {garcons.map(g => {
                    const regs = doAlvo.filter(r => r.vendedor === g);
                    let batidas = 0;
                    return (
                      <tr key={g} className="border-t border-slate-800/70">
                        <td className="py-2 text-slate-200 font-medium">{g}</td>
                        {metas.map(m => {
                          const q = Math.round(contar(regs, m.familia).quantidade);
                          const p = m.meta ? q / m.meta : 0;
                          const projecao = parcial ? Math.round(q / fracao) : null;
                          if (p >= 1) batidas++;
                          return (
                            <td key={m.familia} className="py-2 px-2">
                              <div className="flex items-center gap-2" title={`${g}: ${q} de ${m.meta}${projecao !== null ? ` · projeção ${projecao}` : ""}`}>
                                <div className="flex-1 h-2.5 rounded bg-slate-800 overflow-hidden min-w-[48px]">
                                  <div className="h-full rounded-r" style={{ width: `${Math.min(p, 1) * 100}%`, background: p >= 1 ? VERDE : AZUL }} />
                                </div>
                                <span className={`text-xs font-mono tabular-nums whitespace-nowrap ${p >= 1 ? "text-emerald-400 font-semibold" : "text-slate-300"}`}>{q}</span>
                              </div>
                              {projecao !== null && p < 1 && (
                                <p className={`text-[10px] font-mono mt-0.5 ${projecao >= m.meta ? "text-emerald-400/80" : "text-amber-300/80"}`}>projeção {projecao}</p>
                              )}
                            </td>
                          );
                        })}
                        <td className="py-2 text-right">
                          <span className={`inline-flex items-center gap-1 text-xs font-mono tabular-nums ${batidas === metas.length ? "text-emerald-400 font-semibold" : "text-slate-400"}`}>
                            {batidas === metas.length && <Trophy className="h-3.5 w-3.5" />}{batidas} de {metas.length}
                          </span>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
              {parcial && (
                <p className="text-[11px] text-slate-500 mt-2">
                  Vendas até o dia {ultimoDia} ({pct(fracao)} do mês). Projeção: ritmo atual levado até o fim do mês.
                </p>
              )}
            </div>
          )}
        </>
      )}

      {podeEditar && (metas.length > 0 || editando) && (
        <div className="flex items-center gap-2 mt-4">
          {editando ? (
            <>
              <button onClick={salvar} disabled={salvando || !metas.length} className="inline-flex items-center gap-2 bg-cyan-600 hover:bg-cyan-500 text-white font-semibold text-sm px-4 py-2 rounded-lg cursor-pointer disabled:opacity-50">
                <Save className="h-4 w-4" /> {salvando ? "Salvando…" : `Salvar metas de ${nomeMes(alvo).toLowerCase()}`}
              </button>
              {metaSalva && (
                <button onClick={() => { setEditando(false); setAjustes({}); setCrescimento(metaSalva.crescimento); setAtivas(new Set(metaSalva.metas.map(m => m.familia))); }}
                  className="text-sm text-slate-400 hover:text-white px-2 cursor-pointer">Cancelar</button>
              )}
            </>
          ) : (
            <>
              <button onClick={() => setEditando(true)} className="inline-flex items-center gap-2 bg-slate-800 hover:bg-slate-700 text-slate-200 border border-slate-700 text-sm px-3 py-2 rounded-lg cursor-pointer">Alterar metas</button>
              {salvo && <span className="text-sm text-emerald-400 inline-flex items-center gap-1"><Check className="h-4 w-4" /> Metas salvas</span>}
            </>
          )}
        </div>
      )}
    </div>
  );
}
