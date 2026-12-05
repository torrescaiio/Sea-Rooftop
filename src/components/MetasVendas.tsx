import React, { useEffect, useMemo, useState } from "react";
import { Target, Save, Check } from "lucide-react";
import { appDb } from "../firebase";
import { RegistroVendas, FORA_DO_RANKING, resumir, brl0, pct, nomeMes, periodoAnterior } from "../vendasUtils";

const COL_METAS = "metas_vendas";
const AZUL = "#338ced";

interface MetaGarcom { vendedor: string; base: number; meta: number; mesesBase: string[] }
interface MetaSalva { id: string; periodo: string; crescimento: number; garcons: MetaGarcom[] }

const proximoPeriodo = (p: string) => {
  const [a, m] = p.split("-").map(Number);
  const d = new Date(a, m, 1);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}`;
};
const periodoDe = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}`;
const arredondar = (n: number) => Math.round(n / 100) * 100;
const faturamento = (regs: RegistroVendas[]) => resumir(regs, false).faturamento;
const mediana = (v: number[]) => { const s = [...v].sort((a, b) => a - b); const m = Math.floor(s.length / 2); return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2; };

/**
 * Sugere a meta de cada garçom: média dos 3 últimos meses com vendas (sem couvert),
 * ignorando meses muito abaixo do normal da pessoa (férias, afastamento), mais o crescimento escolhido.
 */
function sugerir(registros: RegistroVendas[], alvo: string, crescimento: number): MetaGarcom[] {
  const anteriores = [...new Set(registros.map(r => r.periodo))].filter(p => p < alvo).sort().reverse();
  const recentes = new Set(anteriores.slice(0, 6));
  const nomes = [...new Set(registros.filter(r => recentes.has(r.periodo) && !FORA_DO_RANKING.has(r.vendedor)).map(r => r.vendedor))];
  return nomes.map(vendedor => {
    const porMes = anteriores.map(p => ({ p, v: faturamento(registros.filter(r => r.periodo === p && r.vendedor === vendedor)) })).filter(x => x.v > 0);
    const normal = mediana(porMes.slice(0, 6).map(x => x.v));
    const validos = porMes.filter(x => x.v >= normal * 0.6).slice(0, 3);
    const base = validos.length ? validos.reduce((s, x) => s + x.v, 0) / validos.length : 0;
    return { vendedor, base, meta: arredondar(base * (1 + crescimento / 100)), mesesBase: validos.map(x => x.p) };
  }).filter(m => m.base > 0).sort((a, b) => b.base - a.base);
}

export default function MetasVendas({ registros, podeEditar }: { registros: RegistroVendas[]; podeEditar: boolean }) {
  const [salvas, setSalvas] = useState<MetaSalva[]>([]);
  const ultimoComDados = useMemo(() => [...new Set(registros.map(r => r.periodo))].sort().pop() || periodoDe(new Date()), [registros]);
  const opcoes = useMemo(() => {
    const s = new Set<string>([periodoDe(new Date()), proximoPeriodo(ultimoComDados), ...salvas.map(m => m.periodo)]);
    return [...s].sort().reverse();
  }, [ultimoComDados, salvas]);
  const [alvo, setAlvo] = useState(periodoDe(new Date()));
  const [crescimento, setCrescimento] = useState(5);
  const [ajustes, setAjustes] = useState<Record<string, string>>({});
  const [editando, setEditando] = useState(false);
  const [salvando, setSalvando] = useState(false);
  const [salvo, setSalvo] = useState(false);

  useEffect(() => { appDb.getAll(COL_METAS).then(l => setSalvas(l as MetaSalva[])).catch(() => {}); }, []);

  const metaSalva = salvas.find(m => m.periodo === alvo) || null;
  useEffect(() => {
    setAjustes({});
    setEditando(!metaSalva);
    if (metaSalva) setCrescimento(metaSalva.crescimento);
  }, [alvo, metaSalva?.id]);

  const sugestao = useMemo(() => sugerir(registros, alvo, crescimento), [registros, alvo, crescimento]);
  const metas: MetaGarcom[] = editando || !metaSalva
    ? sugestao.map(s => {
        const v = Number(String(ajustes[s.vendedor] ?? "").replace(/\./g, "").replace(",", "."));
        return ajustes[s.vendedor] !== undefined && isFinite(v) && v > 0 ? { ...s, meta: v } : s;
      })
    : metaSalva.garcons;

  // Realizado no mês da meta (se já houver vendas importadas)
  const doAlvo = registros.filter(r => r.periodo === alvo);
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
  const totalMeta = metas.reduce((s, m) => s + m.meta, 0);
  const totalRealizado = faturamento(doAlvo.filter(r => !FORA_DO_RANKING.has(r.vendedor)));

  const salvar = async () => {
    setSalvando(true);
    try {
      const agora = new Date().toISOString();
      await appDb.set(COL_METAS, alvo, { periodo: alvo, crescimento, garcons: metas, atualizadoEm: agora, createdAt: metaSalva ? (metaSalva as any).createdAt || agora : agora });
      const l = await appDb.getAll(COL_METAS);
      setSalvas(l as MetaSalva[]);
      setEditando(false);
      setSalvo(true); setTimeout(() => setSalvo(false), 2500);
    } finally { setSalvando(false); }
  };

  const linha = (m: MetaGarcom) => {
    const realizado = faturamento(doAlvo.filter(r => r.vendedor === m.vendedor));
    const p = m.meta ? realizado / m.meta : 0;
    const projecao = fracao > 0 && fracao < 1 ? realizado / fracao : null;
    return { realizado, p, projecao };
  };

  return (
    <div className="bg-slate-900/60 border border-slate-800 rounded-2xl p-4 sm:p-5">
      <div className="flex flex-col sm:flex-row sm:items-start sm:justify-between gap-3 mb-4">
        <div>
          <h3 className="text-sm font-bold text-white flex items-center gap-2"><Target className="h-4 w-4 text-cyan-400" /> Metas de vendas</h3>
          <p className="text-[11px] text-slate-500 mt-1">
            Sugestão: média dos 3 últimos meses de cada garçom (sem couvert), ignorando meses de férias ou afastamento, mais o crescimento escolhido.
          </p>
        </div>
        <select value={alvo} onChange={e => setAlvo(e.target.value)} className="bg-slate-950 border border-slate-800 rounded-lg px-3 py-2 text-sm text-slate-200 shrink-0">
          {opcoes.map(p => <option key={p} value={p}>Meta de {nomeMes(p).toLowerCase()}</option>)}
        </select>
      </div>

      {editando && podeEditar && (
        <div className="flex flex-wrap items-center gap-3 mb-4 bg-slate-950/60 border border-slate-800 rounded-xl px-3 py-2.5">
          <span className="text-sm text-slate-300">Crescimento sobre a média</span>
          <div className="flex rounded-lg border border-slate-700 overflow-hidden text-xs">
            {[0, 5, 10, 15, 20].map(c => (
              <button key={c} onClick={() => { setCrescimento(c); setAjustes({}); }} className={`px-3 py-1.5 cursor-pointer ${crescimento === c ? "bg-cyan-600 text-white" : "text-slate-300 hover:bg-slate-800"}`}>+{c}%</button>
            ))}
          </div>
          <span className="text-[11px] text-slate-500">Dá para ajustar a meta de cada um na tabela antes de salvar.</span>
        </div>
      )}

      {!metas.length ? (
        <p className="text-sm text-slate-500">Sem histórico de vendas suficiente para sugerir metas.</p>
      ) : (
        <div className="overflow-x-auto">
          <table className="w-full text-sm min-w-[560px]">
            <thead>
              <tr className="text-[10px] uppercase tracking-wider text-slate-500 text-left">
                <th className="font-medium pb-2">Garçom</th>
                <th className="font-medium pb-2 text-right">Média (base)</th>
                <th className="font-medium pb-2 text-right">Meta</th>
                <th className="font-medium pb-2 pl-4 w-[38%]">Realizado</th>
                <th className="font-medium pb-2 text-right">{fracao > 0 && fracao < 1 ? "Projeção" : ""}</th>
              </tr>
            </thead>
            <tbody>
              {metas.map(m => {
                const l = linha(m);
                return (
                  <tr key={m.vendedor} className="border-t border-slate-800/70">
                    <td className="py-2 text-slate-200 font-medium">{m.vendedor}</td>
                    <td className="py-2 text-right font-mono tabular-nums text-slate-400" title={`Meses usados: ${m.mesesBase.map(p => nomeMes(p, true)).join(", ")}`}>{brl0(m.base)}</td>
                    <td className="py-2 text-right">
                      {editando && podeEditar ? (
                        <input inputMode="decimal" value={ajustes[m.vendedor] ?? String(m.meta)} onChange={e => setAjustes(a => ({ ...a, [m.vendedor]: e.target.value }))}
                          className="w-24 bg-slate-950 border border-slate-700 rounded-md px-2 py-1 text-right font-mono text-sm text-white focus:outline-none focus:border-cyan-500/60" />
                      ) : <span className="font-mono tabular-nums text-white">{brl0(m.meta)}</span>}
                    </td>
                    <td className="py-2 pl-4">
                      {doAlvo.length ? (
                        <div className="flex items-center gap-2" title={`${m.vendedor}: ${brl0(l.realizado)} de ${brl0(m.meta)}`}>
                          <div className="flex-1 h-3 rounded bg-slate-800 overflow-hidden">
                            <div className="h-full rounded-r" style={{ width: `${Math.min(l.p, 1) * 100}%`, background: AZUL }} />
                          </div>
                          <span className={`w-12 text-right text-xs font-mono tabular-nums ${l.p >= 1 ? "text-emerald-400 font-semibold" : "text-slate-300"}`}>{pct(l.p)}</span>
                        </div>
                      ) : <span className="text-xs text-slate-600">aguardando vendas do mês</span>}
                    </td>
                    <td className="py-2 text-right text-xs font-mono tabular-nums">
                      {l.projecao !== null && (
                        <span className={l.projecao >= m.meta ? "text-emerald-400" : "text-amber-300"}>{brl0(l.projecao)}</span>
                      )}
                    </td>
                  </tr>
                );
              })}
              <tr className="border-t border-slate-700 text-slate-300 font-semibold">
                <td className="py-2">Equipe</td>
                <td className="py-2 text-right font-mono tabular-nums text-slate-400">{brl0(metas.reduce((s, m) => s + m.base, 0))}</td>
                <td className="py-2 text-right font-mono tabular-nums text-white">{brl0(totalMeta)}</td>
                <td className="py-2 pl-4 text-xs font-mono tabular-nums">{doAlvo.length ? `${brl0(totalRealizado)} · ${pct(totalMeta ? totalRealizado / totalMeta : 0)}` : ""}</td>
                <td className="py-2 text-right text-xs font-mono tabular-nums">{fracao > 0 && fracao < 1 ? brl0(totalRealizado / fracao) : ""}</td>
              </tr>
            </tbody>
          </table>
        </div>
      )}

      {fracao > 0 && fracao < 1 && (
        <p className="text-[11px] text-slate-500 mt-2">Projeção: ritmo de vendas até o dia {ultimoDia} levado até o fim do mês. Atualize as vendas pelo favorito do Softcom para acompanhar.</p>
      )}

      {podeEditar && metas.length > 0 && (
        <div className="flex items-center gap-2 mt-4">
          {editando ? (
            <>
              <button onClick={salvar} disabled={salvando} className="inline-flex items-center gap-2 bg-cyan-600 hover:bg-cyan-500 text-white font-semibold text-sm px-4 py-2 rounded-lg cursor-pointer disabled:opacity-50">
                <Save className="h-4 w-4" /> {salvando ? "Salvando…" : `Salvar metas de ${nomeMes(alvo).toLowerCase()}`}
              </button>
              {metaSalva && <button onClick={() => { setEditando(false); setAjustes({}); setCrescimento(metaSalva.crescimento); }} className="text-sm text-slate-400 hover:text-white px-2 cursor-pointer">Cancelar</button>}
            </>
          ) : (
            <>
              <button onClick={() => setEditando(true)} className="inline-flex items-center gap-2 bg-slate-800 hover:bg-slate-700 text-slate-200 border border-slate-700 text-sm px-3 py-2 rounded-lg cursor-pointer">Refazer metas</button>
              {salvo && <span className="text-sm text-emerald-400 inline-flex items-center gap-1"><Check className="h-4 w-4" /> Metas salvas</span>}
            </>
          )}
        </div>
      )}
    </div>
  );
}
