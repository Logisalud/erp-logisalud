'use client';

import { useState, useEffect, useCallback } from 'react';

interface Fila {
  id: string;
  documento_id: string;
  comprobante: string;
  cliente_ruc: string | null;
  razon_social: string;
  monto: number;
  fecha_pago: string;
  registrado_por: string | null;
  voucher_path: string | null;
  voucher_deposito_path: string | null;
  estado_efectivo: 'cobrado_por_depositar' | 'depositado';
  fecha_deposito: string | null;
  referencia: string | null;
  dias_sin_depositar: number | null;
  medio_cobro: 'efectivo' | 'cheque';
  cheque_numero: string | null;
  cheque_banco: string | null;
  cheque_fecha: string | null;
  dias_para_depositar: number | null;
}

interface CuentaBancaria { codigo_interno: string; banco: string; numero_cuenta: string }

const fmt = (n: number) => 'S/ ' + new Intl.NumberFormat('es-PE', { minimumFractionDigits: 2, maximumFractionDigits: 2 }).format(n);
const fmtFecha = (s: string) => { const [y, m, d] = s.split('-'); return `${d}/${m}/${y}`; };
const hoy = () => new Date().toISOString().split('T')[0];

export default function EfectivoPorDepositarPage() {
  const [filas, setFilas]           = useState<Fila[]>([]);
  const [total, setTotal]           = useState(0);
  const [totalEfectivo, setTotalEfectivo] = useState(0);
  const [totalCheques, setTotalCheques]   = useState(0);
  const [cuentas, setCuentas]       = useState<CuentaBancaria[]>([]);
  const [cuentaDep, setCuentaDep]   = useState('');
  const [cargando, setCargando]     = useState(true);
  const [verDepositados, setVerDepositados] = useState(false);
  const [depositandoId, setDepositandoId] = useState<string | null>(null);
  const [fechaDeposito, setFechaDeposito] = useState(hoy());
  const [archivoDep, setArchivoDep] = useState<File | null>(null);
  const [voucherDepPath, setVoucherDepPath] = useState<string | null>(null);
  const [referenciaDep, setReferenciaDep] = useState('');
  const [subiendo, setSubiendo]     = useState(false);
  const [guardando, setGuardando]   = useState(false);
  const [exportando, setExportando] = useState(false);
  const [msg, setMsg]               = useState<{ texto: string; ok: boolean } | null>(null);

  const cargar = useCallback(async () => {
    setCargando(true);
    try {
      const res = await fetch(`/api/efectivo-por-depositar${verDepositados ? '?depositados=1' : ''}`, { cache: 'no-store' });
      const d = await res.json();
      setFilas(d.filas ?? []);
      setTotal(d.total ?? 0);
      setTotalEfectivo(d.total_efectivo ?? 0);
      setTotalCheques(d.total_cheques ?? 0);
    } finally {
      setCargando(false);
    }
  }, [verDepositados]);

  useEffect(() => { cargar(); }, [cargar]);

  // Las cuentas solo hacen falta para depositar un cheque: el efectivo va
  // siempre a la misma y por eso nunca tuvo selector.
  useEffect(() => {
    fetch('/api/cuentas-bancarias', { cache: 'no-store' })
      .then(r => r.json())
      .then(d => setCuentas(d.cuentas ?? []))
      .catch(() => setCuentas([]));
  }, []);

  // El Excel trae SIEMPRE todo el efectivo —depositado o no— aunque la
  // pantalla esté mostrando solo lo pendiente: la pregunta que contesta es
  // "quién pagó en efectivo", no "qué falta llevar al banco". El botón lo
  // dice, para que nadie lo lea como un export de lo que está viendo.
  const exportar = async () => {
    setExportando(true);
    try {
      const res = await fetch('/api/exportar/efectivo');
      if (!res.ok) {
        const d = await res.json().catch(() => ({}));
        throw new Error(d.error ?? 'No se pudo generar el Excel.');
      }
      const blob = await res.blob();
      const href = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = href;
      a.download = `efectivo-cobrado-${hoy()}.xlsx`;
      a.click();
      URL.revokeObjectURL(href);
    } catch (e) {
      setMsg({ texto: String(e instanceof Error ? e.message : e), ok: false });
    } finally {
      setExportando(false);
    }
  };

  const verVoucher = async (path: string) => {
    const res = await fetch(`/api/pagos/voucher-url?path=${encodeURIComponent(path)}`);
    const d = await res.json();
    if (d.url) window.open(d.url, '_blank');
    else alert('No se pudo obtener el voucher.');
  };

  const abrirDeposito = (id: string) => {
    setDepositandoId(id);
    setFechaDeposito(hoy());
    setArchivoDep(null);
    setVoucherDepPath(null);
    setReferenciaDep('');
    setCuentaDep('');
    setMsg(null);
  };

  const onArchivoDepChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setArchivoDep(file);
    setVoucherDepPath(null);
    setSubiendo(true);
    const fd = new FormData();
    fd.append('file', file);
    const res  = await fetch('/api/pagos/upload', { method: 'POST', body: fd });
    const data = await res.json();
    if (data.error) { alert(`Error al subir: ${data.error}`); setSubiendo(false); return; }
    setVoucherDepPath(data.path);
    setSubiendo(false);
  };

  const confirmarDeposito = async () => {
    if (!depositandoId || !fechaDeposito) return;
    setGuardando(true); setMsg(null);
    try {
      const res = await fetch('/api/efectivo-por-depositar/depositar', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          pago_id: depositandoId,
          fecha_deposito: fechaDeposito,
          ...(voucherDepPath ? { voucher_deposito_path: voucherDepPath } : {}),
          ...(referenciaDep.trim() ? { referencia: referenciaDep.trim() } : {}),
          ...(cuentaDep ? { cuenta_bancaria_codigo: cuentaDep } : {}),
        }),
      });
      const d = await res.json();
      if (!res.ok) throw new Error(d.error ?? 'Error');
      setMsg({ texto: d.aviso ? `✓ Marcado como depositado. ${d.aviso}` : '✓ Marcado como depositado.', ok: true });
      setDepositandoId(null);
      await cargar();
    } catch (e) {
      setMsg({ texto: String(e), ok: false });
    } finally {
      setGuardando(false);
    }
  };

  return (
    <div className="min-h-screen bg-gray-50 font-poppins">
      <header className="px-6 py-4" style={{ background: 'linear-gradient(135deg, #4BB168 0%, #4ABCC2 100%)' }}>
        <div className="max-w-5xl mx-auto flex items-center justify-between">
          <div>
            <h1 className="text-white text-2xl font-oswald tracking-wide">LOGISALUD</h1>
            <p className="text-white/70 text-sm">Efectivo y cheques por depositar</p>
          </div>
          <a href="/cobranzas" className="text-white/80 hover:text-white text-sm">&larr; Menú</a>
        </div>
      </header>

      <main className="max-w-5xl mx-auto mt-6 px-4 pb-16">
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5 mb-5">
          <div className="bg-white rounded-xl border border-gray-200 p-4">
            <p className="text-xs uppercase tracking-wider text-gray-400">Pendientes de depositar</p>
            <p className="font-oswald text-2xl text-gray-800">{filas.filter(f => f.estado_efectivo === 'cobrado_por_depositar').length}</p>
          </div>
          <div className="bg-white rounded-xl border border-gray-200 p-4">
            <p className="text-xs uppercase tracking-wider text-gray-400">Monto total pendiente</p>
            <p className="font-oswald text-2xl text-amber-600">{fmt(total)}</p>
          </div>
          <div className="bg-white rounded-xl border border-gray-200 p-4">
            <p className="text-xs uppercase tracking-wider text-gray-400">💵 En efectivo</p>
            <p className="font-oswald text-2xl text-amber-600">{fmt(totalEfectivo)}</p>
          </div>
          <div className="bg-white rounded-xl border border-gray-200 p-4">
            <p className="text-xs uppercase tracking-wider text-gray-400">🧾 En cheques</p>
            <p className="font-oswald text-2xl text-sky-600">{fmt(totalCheques)}</p>
          </div>
        </div>

        <div className="flex items-center justify-between gap-4 flex-wrap mb-4">
          <label className="flex items-center gap-2 text-sm text-gray-600 cursor-pointer">
            <input type="checkbox" checked={verDepositados} onChange={e => setVerDepositados(e.target.checked)} className="accent-logisalud-teal" />
            Incluir ya depositados (historial completo)
          </label>

          <button
            onClick={exportar}
            disabled={exportando}
            title="Incluye todos los cobros en efectivo, depositados y pendientes"
            className="px-4 py-2 rounded-lg text-sm font-medium border border-gray-200 bg-white text-gray-700 hover:bg-gray-50 disabled:opacity-60 flex items-center gap-2"
          >
            <span style={{ color: '#4BB168' }}>↓</span>
            {exportando ? 'Generando…' : 'Exportar todo el efectivo a Excel'}
          </button>
        </div>

        {msg && (
          <div className={`p-3 rounded-lg text-sm mb-4 ${msg.ok ? 'bg-green-50 border border-green-200 text-green-700' : 'bg-red-50 border border-red-200 text-red-700'}`}>
            {msg.texto}
          </div>
        )}

        {cargando ? (
          <div className="text-center py-16 text-gray-400 text-sm">Cargando…</div>
        ) : filas.length === 0 ? (
          <div className="text-center py-16 text-gray-400 text-sm bg-white rounded-xl border border-gray-200">
            No hay efectivo ni cheques pendientes de depositar. 🎉
          </div>
        ) : (
          <div className="bg-white rounded-xl border border-gray-200 shadow-sm overflow-hidden">
            <div className="divide-y divide-gray-100">
              {filas.map(f => {
                const depositado = f.estado_efectivo === 'depositado';
                return (
                  <div key={f.id} className={`px-5 py-4 ${depositado ? 'opacity-75' : ''}`}>
                    <div className="flex items-start justify-between gap-4 flex-wrap">
                      <div className="min-w-0">
                        <div className="flex items-center gap-2 flex-wrap">
                          <span className="font-mono font-semibold text-logisalud-green text-sm">{f.comprobante}</span>
                          {depositado ? (
                            <>
                              <span className="text-xs px-2 py-0.5 rounded-full font-medium bg-green-100 text-green-700">
                                💵 Depositado {f.fecha_deposito ? `(${fmtFecha(f.fecha_deposito)})` : ''}
                              </span>
                              {f.referencia && <span className="text-xs text-gray-500">Ref: {f.referencia}</span>}
                            </>
                          ) : f.dias_para_depositar !== null ? (
                            // Cheque que todavía no llegó a su fecha: no es atraso, es espera.
                            <span className="text-xs px-2 py-0.5 rounded-full font-medium bg-sky-100 text-sky-700">
                              🧾 Se puede depositar en {f.dias_para_depositar} {f.dias_para_depositar === 1 ? 'día' : 'días'}
                            </span>
                          ) : f.dias_sin_depositar !== null ? (
                            <span className="text-xs px-2 py-0.5 rounded-full font-medium bg-amber-100 text-amber-700">
                              {f.medio_cobro === 'cheque' ? '🧾' : '💵'} {f.dias_sin_depositar} {f.dias_sin_depositar === 1 ? 'día' : 'días'} sin depositar
                            </span>
                          ) : (
                            <span className="text-xs px-2 py-0.5 rounded-full font-medium bg-sky-100 text-sky-700">
                              {f.medio_cobro === 'cheque' ? '🧾 Ya se puede depositar' : '💵 Listo para depositar'}
                            </span>
                          )}
                        </div>
                        <p className="text-gray-700 text-sm font-medium mt-0.5">{f.razon_social}</p>
                        <p className="text-gray-400 text-xs">RUC {f.cliente_ruc}</p>
                        {f.medio_cobro === 'cheque' && (
                          <p className="text-xs text-sky-700 mt-1 font-medium">
                            Cheque N° {f.cheque_numero}
                            {f.cheque_banco && ` · ${f.cheque_banco}`}
                            {f.cheque_fecha && ` · fecha ${fmtFecha(f.cheque_fecha)}`}
                          </p>
                        )}
                        <p className="text-xs text-gray-400 mt-1">
                          {f.medio_cobro === 'cheque' ? 'Recibido el ' : 'Cobrado el '}{fmtFecha(f.fecha_pago)}
                          {f.registrado_por && <> · por <span className="text-gray-600">{f.registrado_por}</span></>}
                        </p>
                        <div className="flex items-center gap-3 mt-1.5">
                          {f.voucher_path && (
                            <button onClick={() => verVoucher(f.voucher_path as string)} className="text-xs text-logisalud-teal hover:underline font-medium">
                              Ver voucher de cobro ↗
                            </button>
                          )}
                          {depositado && f.voucher_deposito_path && (
                            <button onClick={() => verVoucher(f.voucher_deposito_path as string)} className="text-xs text-green-700 hover:underline font-medium">
                              Ver voucher de depósito ↗
                            </button>
                          )}
                        </div>
                      </div>
                      <div className="text-right shrink-0">
                        <p className="text-xl font-bold text-gray-800">{fmt(Number(f.monto))}</p>
                        {!depositado && depositandoId !== f.id && (
                          <button
                            onClick={() => abrirDeposito(f.id)}
                            className="mt-2 px-4 py-2 rounded-lg text-sm font-medium text-white transition"
                            style={{ background: 'linear-gradient(135deg, #4BB168 0%, #4ABCC2 100%)' }}
                          >
                            Marcar como depositado
                          </button>
                        )}
                      </div>
                    </div>

                    {depositandoId === f.id && (
                      <div className="mt-3 p-3 rounded-lg bg-blue-50/40 border border-blue-100 space-y-3">
                        <div className="flex items-end gap-3 flex-wrap">
                          <div>
                            <label className="block text-xs text-gray-500 mb-1">Fecha de depósito</label>
                            <input
                              type="date" value={fechaDeposito}
                              onChange={e => setFechaDeposito(e.target.value)}
                              className="px-3 py-2 border border-gray-200 rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-logisalud-teal"
                            />
                          </div>
                          <div>
                            <label className="block text-xs text-gray-500 mb-1">Referencia / N° operación (opcional)</label>
                            <input
                              type="text" value={referenciaDep}
                              onChange={e => setReferenciaDep(e.target.value)}
                              placeholder="OP-123456"
                              className="px-3 py-2 border border-gray-200 rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-logisalud-teal"
                            />
                          </div>
                          {f.medio_cobro === 'cheque' && cuentas.length > 0 && (
                            <div>
                              <label className="block text-xs text-gray-500 mb-1">¿A qué cuenta entró?</label>
                              <select
                                value={cuentaDep}
                                onChange={e => setCuentaDep(e.target.value)}
                                className="px-3 py-2 border border-gray-200 rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-logisalud-teal"
                              >
                                <option value="">Elegir…</option>
                                {cuentas.map(c => (
                                  <option key={c.codigo_interno} value={c.codigo_interno}>
                                    {c.banco} — {c.numero_cuenta}
                                  </option>
                                ))}
                              </select>
                            </div>
                          )}
                          <div>
                            <label className="flex items-center gap-2 px-3 py-2 border border-dashed border-gray-300 rounded-lg cursor-pointer hover:border-logisalud-teal transition text-xs">
                              <span>📎</span>
                              <span className="text-gray-500">
                                {archivoDep ? archivoDep.name : 'Voucher del depósito (opcional)'}
                              </span>
                              {subiendo && <span className="text-gray-400">Subiendo…</span>}
                              {voucherDepPath && <span className="text-green-600">✓ Listo</span>}
                              <input type="file" accept="image/*,.pdf" onChange={onArchivoDepChange} className="hidden" />
                            </label>
                          </div>
                        </div>
                        <div className="flex gap-2">
                          <button
                            onClick={confirmarDeposito}
                            disabled={guardando || subiendo}
                            className="px-4 py-2 rounded-lg text-sm font-medium text-white disabled:opacity-50 transition"
                            style={{ background: 'linear-gradient(135deg, #4BB168 0%, #4ABCC2 100%)' }}
                          >
                            {guardando ? 'Guardando…' : 'Confirmar depósito'}
                          </button>
                          <button onClick={() => setDepositandoId(null)} className="px-4 py-2 rounded-lg text-sm text-gray-500 border border-gray-200 hover:bg-gray-50 transition">
                            Cancelar
                          </button>
                        </div>
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          </div>
        )}
      </main>
    </div>
  );
}
