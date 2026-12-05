import React, { useEffect, useMemo, useState } from "react";
import { Layers } from "lucide-react";
import { carregarGruposPorMes, nomeGrupo, brl, brl0, pct, GrupoMes } from "../vendasUtils";

// Cores (validadas no fundo escuro): azul para magnitude
const AZUL = "#338ced";
const AZUL_ESCURO = "#1b64be";
const MESES = ["Jan", "Fev", "Mar", "Abr", "Mai", "Jun", "Jul", "Ago", "Set", "Out", "Nov", "Dez"];

type Modo = "valor" | "percentual";

const compacto = (n: number) =>
  n >= 1000 ? `${(n / 1000).toLocaleString("pt-BR", { maximumFractionDigits: n >= 100000 ? 0 : 1 })} mil` : n.toLocaleString("pt-BR", { maximumFractionDigits: 0 });

/** Faturamento de cada grupo do Softcom, mês a mês, somando todos os vendedores. */
export default function FaturamentoPorGrupo() {
  const [dados, setDados] = useState<{ periodo: string; grupos: GrupoMes[]; total: number }[]>([]);
  const [carregando, setCarregando] = useState(true);
  const [erro, setErro] = useState(false);
  const [ano, setAno] = useState("");
  const [modo, setModo] = useState<Modo>("valor");
  const [selecionado, setSelecionado] = useState("");

  useEffect(() => {
    carregarGruposPorMes()
      .then(d => { setDados(d); setAno(d.length ? d[d.length - 1].periodo.slice(0, 4) : ""); })
      .catch(() => setErro(true))
      .finally(() => setCarregando(false));
  }, []);

  const anos = useMemo(() => [...new Set(dados.map(d => d.periodo.slice(0, 4)))].sort().reverse(), [dados]);

  const tabela = useMemo(() => {
    const porMes: (Map<string, number> | null)[] = MESES.map((_, i) => {
      const d = dados.find(x => x.periodo === `${ano}-${String(i + 1).padStart(2, "0")}`);
      return d ? new Map(d.grupos.map(g => [g.grupo, g.valor])) : null;
    });
    const totalMes = porMes.map(m => (m ? [...m.values()].reduce((s, v) => s + v, 0) : null));
    const nomes = new Set<string>();
    porMes.forEach(m => m?.forEach((_, g) => nomes.add(g)));
    const linhas = [...nomes].map(g => {
      const valores = porMes.map(m => (m ? m.get(g) || 0 : null));
      return { grupo: g, valores, total: valores.reduce((s: number, v) => s + (v || 0), 0) };
    }).filter(l => l.total > 0).sort((a, b) => b.total - a.total);
    const totalAno = totalMes.reduce((s: number, v) => s + (v || 0), 0);
    const max = Math.max(...linhas.flatMap(l => l.valores.map(v => v || 0)), 1);
    const maxPct = Math.max(...linhas.flatMap(l => l.valores.map((v, i) => (v && totalMes[i] ? v / totalMes[i]! : 0))), 0.01);
    return { linhas, totalMes, totalAno, max, maxPct };
  }, [dados, ano]);

  useEffect(() => {
    if (tabela.linhas.length && !tabela.linhas.some(l => l.grupo === selecionado)) setSelecionado(tabela.linhas[0].grupo);
  }, [tabela, selecionado]);

  if (carregando) return <div className="bg-[#0A0A0A] border border-white/10 rounded-2xl p-6 text-sm text-slate-500">Carregando faturamento por grupo…</div>;
  if (erro) return <div className="bg-[#0A0A0A] border border-white/10 rounded-2xl p-6 text-sm text-rose-300">Não foi possível carregar o faturamento por grupo.</div>;
  if (!dados.length) return null;

  const linhaSel = tabela.linhas.find(l => l.grupo === selecionado);
  const maxSel = Math.max(...(linhaSel?.valores.map(v => v || 0) || [0]), 1);

  return (
    <div className="bg-[#0A0A0A] border border-white/10 rounded-2xl p-5 md:p-6 min-w-0">
      <div className="flex flex-col md:flex-row md:items-end md:justify-between gap-3 mb-4">
        <div>
          <h3 className="text-sm font-bold text-white tracking-widest uppercase flex items-center gap-2">
            <Layers className="h-4 w-4 text-cyan-400" /> Faturamento por grupo
          </h3>
          <p className="text-[11px] text-slate-500 mt-1">
            Grupos do Softcom, mês a mês, somando todos os vendedores (inclui couvert e eventos). Clique num grupo para ver o gráfico.
          </p>
        </div>
        <div className="flex items-center gap-2">
          {anos.length > 1 && (
            <select value={ano} onChange={e => setAno(e.target.value)} className="bg-slate-950 border border-slate-800 rounded-lg px-3 py-1.5 text-sm text-slate-200">
              {anos.map(a => <option key={a} value={a}>{a}</option>)}
            </select>
          )}
          <div className="flex rounded-lg border border-slate-700 overflow-hidden text-xs">
            <button onClick={() => setModo("valor")} className={`px-3 py-1.5 cursor-pointer ${modo === "valor" ? "bg-slate-700 text-white" : "text-slate-400 hover:text-slate-200"}`}>R$</button>
            <button onClick={() => setModo("percentual")} className={`px-3 py-1.5 cursor-pointer ${modo === "percentual" ? "bg-slate-700 text-white" : "text-slate-400 hover:text-slate-200"}`}>% do mês</button>
          </div>
        </div>
      </div>

      <div className="overflow-x-auto -mx-1 px-1">
        <table className="w-full text-xs border-separate" style={{ borderSpacing: 2 }}>
          <thead>
            <tr className="text-slate-500">
              <th className="text-left font-medium pb-1 pr-2 sticky left-0 bg-[#0A0A0A] min-w-[140px]">Grupo</th>
              {MESES.map((m, i) => <th key={m} className={`font-medium pb-1 px-1 text-center ${tabela.totalMes[i] === null ? "text-slate-700" : ""}`}>{m}</th>)}
              <th className="font-medium pb-1 pl-2 text-right">Total {ano}</th>
              <th className="font-medium pb-1 pl-2 text-right">%</th>
            </tr>
          </thead>
          <tbody>
            {tabela.linhas.map(l => {
              const ativo = l.grupo === selecionado;
              return (
                <tr key={l.grupo} onClick={() => setSelecionado(l.grupo)} className="cursor-pointer group">
                  <td className={`pr-2 py-0.5 whitespace-nowrap sticky left-0 bg-[#0A0A0A] ${ativo ? "text-cyan-300 font-semibold" : "text-slate-300 group-hover:text-white"}`}>{nomeGrupo(l.grupo)}</td>
                  {l.valores.map((v, i) => {
                    if (v === null) return <td key={i} className="text-center text-slate-700">—</td>;
                    const p = tabela.totalMes[i] ? v / tabela.totalMes[i]! : 0;
                    const intensidade = modo === "valor" ? v / tabela.max : p / tabela.maxPct;
                    const forte = intensidade > 0.55;
                    return (
                      <td key={i} className={`text-center rounded px-1.5 py-1.5 font-mono tabular-nums whitespace-nowrap ${forte ? "text-white" : "text-slate-300"}`}
                        style={{ background: v ? `rgba(51,140,237,${(0.08 + intensidade * 0.72).toFixed(2)})` : "transparent" }}
                        title={`${nomeGrupo(l.grupo)} · ${MESES[i]}/${ano}: ${brl(v)} (${pct(p, 1)} do mês)`}>
                        {v ? (modo === "valor" ? compacto(v) : pct(p, p < 0.1 ? 1 : 0)) : "0"}
                      </td>
                    );
                  })}
                  <td className="text-right pl-2 font-mono tabular-nums text-slate-200 whitespace-nowrap">{brl0(l.total)}</td>
                  <td className="text-right pl-2 font-mono tabular-nums text-slate-400">{pct(l.total / (tabela.totalAno || 1), 1)}</td>
                </tr>
              );
            })}
            <tr className="text-slate-300 font-semibold">
              <td className="pr-2 pt-2 sticky left-0 bg-[#0A0A0A] border-t border-slate-700">Total do mês</td>
              {tabela.totalMes.map((t, i) => (
                <td key={i} className="text-center pt-2 font-mono tabular-nums border-t border-slate-700 whitespace-nowrap">{t === null ? <span className="text-slate-700">—</span> : compacto(t)}</td>
              ))}
              <td className="text-right pl-2 pt-2 font-mono tabular-nums border-t border-slate-700 whitespace-nowrap">{brl0(tabela.totalAno)}</td>
              <td className="border-t border-slate-700" />
            </tr>
          </tbody>
        </table>
      </div>

      {linhaSel && (
        <div className="mt-5">
          <p className="text-xs font-semibold text-slate-300 mb-2">
            {nomeGrupo(linhaSel.grupo)} · {ano} <span className="text-slate-500 font-normal">· total {brl(linhaSel.total)}</span>
          </p>
          <div className="flex items-end gap-1 border-b border-slate-700" style={{ height: 120 }}>
            {linhaSel.valores.map((v, i) => (
              <div key={i} className="flex-1 h-full flex flex-col justify-end items-center group" title={v === null ? `${MESES[i]}: sem dados` : `${MESES[i]}/${ano}: ${brl(v)}`}>
                {v !== null && v === maxSel && <span className="text-[10px] text-slate-300 font-mono mb-0.5 whitespace-nowrap">{compacto(v)}</span>}
                <div className="w-full max-w-[40px] rounded-t group-hover:brightness-125" style={{ height: v ? `${(v / maxSel) * 100}px` : 0, background: v === maxSel ? AZUL : AZUL_ESCURO, minHeight: v ? 2 : 0 }} />
              </div>
            ))}
          </div>
          <div className="flex gap-1 mt-1">
            {MESES.map(m => <span key={m} className="flex-1 text-center text-[10px] text-slate-500">{m}</span>)}
          </div>
        </div>
      )}
    </div>
  );
}
