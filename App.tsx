
import React, { useState, useMemo, useEffect } from 'react';
import { INITIAL_STATE } from './constants';
import { ClosureState, SummaryData, Worker, ClosureRecord, InventoryItem, EntryItem } from './types';
import InputSection from './components/InputSection';
import PaymentSection from './components/PaymentSection';
import { jsPDF } from 'jspdf';
import 'jspdf-autotable';
import { getSmartAudit } from './geminiService';

type Tab = 'CIERRE' | 'REPORTES' | 'VERIFICACION' | 'NOMINA' | 'PERSONAL' | 'CONFIG';

const App: React.FC = () => {
  const [activeTab, setActiveTab] = useState<Tab>('CIERRE');
  const [currentViewDate, setCurrentViewDate] = useState<Date>(new Date());
  const [selectedDayDate, setSelectedDayDate] = useState<string>(new Date().toISOString().split('T')[0]);
  const [verifyingRecordId, setVerifyingRecordId] = useState<string | null>(null);
  const [auditText, setAuditText] = useState<string>('');
  const [loadingAudit, setLoadingAudit] = useState<boolean>(false);

  const [state, setState] = useState<ClosureState>(() => {
    const saved = localStorage.getItem('bm_current_state');
    return saved ? JSON.parse(saved) : INITIAL_STATE;
  });
  
  const [workers, setWorkers] = useState<Worker[]>(() => {
    const saved = localStorage.getItem('bm_workers');
    return saved ? JSON.parse(saved) : [];
  });
  
  const [history, setHistory] = useState<ClosureRecord[]>(() => {
    const saved = localStorage.getItem('bm_history');
    return saved ? JSON.parse(saved) : [];
  });

  const [configPettyCash, setConfigPettyCash] = useState<{bs: number, usd: number}>(() => {
    const saved = localStorage.getItem('bm_config_petty');
    return saved ? JSON.parse(saved) : { bs: 0, usd: 0 };
  });

  useEffect(() => localStorage.setItem('bm_config_petty', JSON.stringify(configPettyCash)), [configPettyCash]);

  useEffect(() => {
    if (!verifyingRecordId) {
      localStorage.setItem('bm_current_state', JSON.stringify(state));
    }
  }, [state, verifyingRecordId]);

  useEffect(() => localStorage.setItem('bm_workers', JSON.stringify(workers)), [workers]);
  useEffect(() => localStorage.setItem('bm_history', JSON.stringify(history)), [history]);

  const todayStr = new Date().toISOString().split('T')[0];
  
  useEffect(() => {
    if (activeTab === 'CIERRE' && !verifyingRecordId) {
      const yesterday = new Date();
      yesterday.setDate(yesterday.getDate() - 1);
      const yesterdayStr = yesterday.toISOString().split('T')[0];
      const prevRecord = history.find(r => r.state.metadata.date === yesterdayStr);

      setState(prev => ({
        ...prev,
        pettyCash: {
          ...prev.pettyCash,
          bsBase: prevRecord ? prevRecord.state.pettyCash.bsFinal : configPettyCash.bs,
          usdBase: prevRecord ? prevRecord.state.pettyCash.usdFinal : configPettyCash.usd,
        }
      }));
    }
  }, [activeTab, history, configPettyCash, verifyingRecordId]);

  const weekRange = useMemo(() => {
    const d = new Date(currentViewDate);
    const day = d.getDay();
    const diff = d.getDate() - day + (day === 0 ? -6 : 1);
    const monday = new Date(d.setDate(diff));
    monday.setHours(0, 0, 0, 0);
    const weekDays = [];
    for (let i = 0; i < 7; i++) {
      const dayDate = new Date(monday);
      dayDate.setDate(monday.getDate() + i);
      weekDays.push(dayDate);
    }
    return { monday, weekDays };
  }, [currentViewDate]);

  const selectedDayRecord = useMemo(() => {
    return history.find(r => r.state.metadata.date === selectedDayDate);
  }, [history, selectedDayDate]);

  const filteredHistory = useMemo(() => {
    const monday = new Date(weekRange.monday);
    const sunday = new Date(monday);
    sunday.setDate(monday.getDate() + 6);
    sunday.setHours(23, 59, 59, 999);
    
    return history.filter(record => {
      const recordDate = new Date(record.state.metadata.date + 'T00:00:00');
      return recordDate >= monday && recordDate <= sunday;
    });
  }, [history, weekRange]);

  const navigateWeek = (weeks: number) => {
    const newDate = new Date(currentViewDate);
    newDate.setDate(newDate.getDate() + (weeks * 7));
    setCurrentViewDate(newDate);
  };

  const calculateSummary = (s: ClosureState): SummaryData => {
    const rate = s.exchangeRate || 1;
    
    const totalBackingBetsUSD = s.tripletaStats.reduce((acc, curr) => {
      return acc + (curr.opened * curr.betAmountPerUnit);
    }, 0);

    const enrichedIncomes = s.incomes.map(income => {
      let value = income.value;
      const invItem = s.inventory.find(inv => inv.id === income.id);
      
      if (invItem && income.isAutoCalculated && !income.id.startsWith('inc-tt-')) {
        const sold = Math.max(0, invItem.initialStock - invItem.finalStock);
        value = sold * invItem.unitPrice;
      }
      
      if (income.id.startsWith('inc-tt-') && income.isAutoCalculated) {
        const stat = s.tripletaStats.find(t => t.id === income.id);
        const priceItem = s.inventory.find(inv => inv.id === income.id);
        if (stat && priceItem) {
          value = stat.ticketsSold * priceItem.unitPrice;
        }
      }

      return { ...income, value };
    });

    const incBsTotal = enrichedIncomes.filter(i => i.currency === 'BS').reduce((acc, curr) => acc + curr.value, 0);
    const incUSDTotal = enrichedIncomes.filter(i => i.currency === 'USD').reduce((acc, curr) => acc + curr.value, 0);
    const expBs = s.expenses.filter(i => i.currency === 'BS').reduce((acc, curr) => acc + curr.value, 0);
    const expUSDTotal = s.expenses.filter(i => i.currency === 'USD').reduce((acc, curr) => acc + curr.value, 0);
    
    const tripletaCommUSD = s.tripletaStats.reduce((acc, curr) => {
      return acc + (curr.completed * curr.commissionPerUnit);
    }, 0);

    const pettyUsageBsUSD = (s.pettyCash.bsBase - s.pettyCash.bsFinal) / rate;
    const pettyUsageUSD = (s.pettyCash.usdBase - s.pettyCash.usdFinal);
    const totalPettyUsageUSD = pettyUsageBsUSD + pettyUsageUSD;

    const netUSD = (incBsTotal / rate) + incUSDTotal 
                   - (expBs / rate) - expUSDTotal 
                   - totalBackingBetsUSD 
                   - totalPettyUsageUSD;
    
    const payBsTotal = s.payments.filter(p => p.currency === 'BS').reduce((acc, curr) => acc + (curr.isDeduction ? -curr.value : curr.value), 0);
    const payUSDTotal = s.payments.filter(p => p.currency === 'USD').reduce((acc, curr) => acc + (curr.isDeduction ? -curr.value : curr.value), 0);
    const finalPaymentsUSD = (payBsTotal / rate) + payUSDTotal;
    
    return {
      totalIncomeBs: incBsTotal, totalIncomeUSD: (incBsTotal / rate) + incUSDTotal,
      totalExpenseBs: expBs, totalExpenseUSD: (expBs / rate) + expUSDTotal,
      tripletaSalesUSD: enrichedIncomes.filter(i => i.id.startsWith('inc-tt-')).reduce((acc, curr) => acc + (curr.currency === 'BS' ? curr.value / rate : curr.value), 0),
      tripletaCommissionUSD: tripletaCommUSD,
      tripleteraPayableCommissionUSD: tripletaCommUSD,
      pettyCashUsageBs: s.pettyCash.bsBase - s.pettyCash.bsFinal,
      pettyCashUsageUSD: totalPettyUsageUSD,
      netIncomeUSD: netUSD, totalPaymentsUSD: finalPaymentsUSD,
      differenceUSD: netUSD - finalPaymentsUSD,
      tripletaBetAmountUSD: 0,
      totalBackingBetsUSD
    };
  };

  const parseNumberInput = (val: string): number => {
    const cleanVal = val.replace(/[^0-9.]/g, '');
    if (cleanVal === '' || cleanVal === '.') return 0;
    return parseFloat(cleanVal);
  };

  const getDiffColorClass = (diff: number, mode?: 'border') => {
    const isSignificant = Math.abs(diff) > 0.01;
    if (mode === 'border') {
      if (!isSignificant) return 'border-slate-200 bg-slate-50';
      return diff > 0 ? 'border-rose-200 bg-rose-50' : 'border-emerald-200 bg-emerald-50';
    }
    if (!isSignificant) return 'text-slate-400';
    return diff > 0 ? 'text-rose-600' : 'text-emerald-600';
  };

  const handlePaymentChange = (id: string, val: number) => {
    setState(prev => ({
      ...prev,
      payments: prev.payments.map(p => p.id === id ? { ...p, value: val } : p)
    }));
  };

  const generatePDF = (record: ClosureRecord) => {
    const doc = new jsPDF();
    const { state: s, summary: sum } = record;
    const rate = s.exchangeRate || 1;

    doc.setFontSize(20);
    doc.text(`BetMaster - Cierre ${s.metadata.date}`, 14, 20);
    doc.setFontSize(10);
    doc.text(`Tasa: ${rate} Bs/$ | Generado: ${new Date().toLocaleString()}`, 14, 28);
    
    const cashierNames = workers.filter(w => s.metadata.cashierIds.includes(w.id)).map(w => w.name).join(', ');
    const tripleteraName = workers.find(w => w.id === s.metadata.tripleteraId)?.name || 'N/A';
    doc.text(`Cajeras: ${cashierNames} | Tripletera: ${tripleteraName}`, 14, 34);
    doc.text(`Horario: ${s.metadata.openingTime} - ${s.metadata.closingTime}`, 14, 40);

    (doc as any).autoTable({
      startY: 46,
      head: [['Concepto', 'Monto (Moneda)', 'Equivalente USD']],
      body: [
        ['Ingresos Brutos', `${sum.totalIncomeBs.toLocaleString()} Bs / $${(sum.totalIncomeUSD - (sum.totalIncomeBs/rate)).toFixed(2)}`, `$${sum.totalIncomeUSD.toFixed(2)}`],
        ['Egresos Reportados', `${sum.totalExpenseBs.toLocaleString()} Bs / $${(sum.totalExpenseUSD - (sum.totalExpenseBs/rate)).toFixed(2)}`, `-$${sum.totalExpenseUSD.toFixed(2)}`],
        ['Respaldos Tripletas (Deducción)', '-', `-$${sum.totalBackingBetsUSD.toFixed(2)}`],
        ['Uso Caja Chica (Neto)', '-', `-$${sum.pettyCashUsageUSD.toFixed(2)}`],
        ['Meta de Caja Esperada', '-', `$${sum.netIncomeUSD.toFixed(2)}`],
        ['Total Reportado en Pagos', '-', `$${sum.totalPaymentsUSD.toFixed(2)}`],
        ['Diferencia Final', '-', `$${sum.differenceUSD.toFixed(2)}`],
      ],
      theme: 'grid',
      headStyles: { fillStyle: [30, 41, 59] }
    });

    doc.save(`Cierre_${s.metadata.date}.pdf`);
  };

  const saveVerification = () => {
    if (!verifyingRecordId) return;
    setHistory(prev => prev.map(record => {
      if (record.id === verifyingRecordId) {
        return {
          ...record,
          state: JSON.parse(JSON.stringify(state)),
          summary: calculateSummary(state),
          verifiedAt: new Date().toISOString()
        };
      }
      return record;
    }));
    setVerifyingRecordId(null);
    const saved = localStorage.getItem('bm_current_state');
    if (saved) setState(JSON.parse(saved));
    else setState(INITIAL_STATE);
    alert("Verificación guardada.");
  };

  const handleSmartAudit = async (record: ClosureRecord) => {
    setLoadingAudit(true);
    setAuditText('');
    const result = await getSmartAudit(record.summary, record.state);
    setAuditText(result || "No se pudo generar la auditoría.");
    setLoadingAudit(false);
  };

  const renderClosureView = (data: ClosureState, sum: SummaryData, isReadOnly: boolean = false, isVerification: boolean = false) => {
    const incomesToDisplay = data.incomes.map(income => {
      let value = income.value;
      const invItem = data.inventory.find(inv => inv.id === income.id);
      
      if (invItem && income.isAutoCalculated && !income.id.startsWith('inc-tt-')) {
        const sold = Math.max(0, invItem.initialStock - invItem.finalStock);
        value = sold * invItem.unitPrice;
      }
      
      if (income.id.startsWith('inc-tt-') && income.isAutoCalculated) {
        const stat = data.tripletaStats.find(t => t.id === income.id);
        const priceItem = data.inventory.find(inv => inv.id === income.id);
        if (stat && priceItem) {
          value = stat.ticketsSold * priceItem.unitPrice;
        }
      }
      return { ...income, value };
    });

    return (
      <div className="space-y-8 pb-64 animate-in fade-in duration-500">
        {(isReadOnly || isVerification) && (
          <div className={`p-4 rounded-2xl flex items-center justify-between shadow-lg mb-8 italic ${isVerification ? 'bg-rose-700' : 'bg-blue-600'} text-white`}>
            <span className="font-black uppercase text-xs tracking-widest">{isVerification ? 'MODO VERIFICACIÓN' : 'AUDITORÍA'}: {data.metadata.date}</span>
            <div className="flex gap-2">
              <button onClick={() => generatePDF(selectedDayRecord || { id: 'temp', state: data, summary: sum, timestamp: '' })} className="bg-white text-slate-900 px-4 py-1 rounded-lg text-[10px] font-black uppercase">Descargar PDF</button>
              {isReadOnly && <button onClick={() => handleSmartAudit(selectedDayRecord!)} disabled={loadingAudit} className="bg-white text-blue-700 px-4 py-1 rounded-lg text-[10px] font-black uppercase">{loadingAudit ? '...' : 'Smart Audit'}</button>}
              {isVerification && <button onClick={() => saveVerification()} className="bg-white text-rose-700 px-4 py-1 rounded-lg text-[10px] font-black uppercase">Confirmar Cambios</button>}
            </div>
          </div>
        )}

        <div className="grid grid-cols-1 lg:grid-cols-4 gap-6">
           <div className={`p-6 rounded-[32px] border shadow-sm transition-all duration-300 ${data.exchangeRate <= 1 ? 'bg-rose-50 border-rose-200' : 'bg-white'}`}>
              <label className="text-[10px] font-black uppercase mb-2 block opacity-70">Tasa del Día (Bs/$)</label>
              <input type="text" disabled={isReadOnly} value={data.exchangeRate || ''} onChange={(e) => !isReadOnly && setState(prev => ({...prev, exchangeRate: parseNumberInput(e.target.value)}))} className="w-full text-3xl font-black outline-none bg-transparent" placeholder="0.00" />
              {data.exchangeRate <= 1 && <p className="text-[8px] font-black text-rose-600 uppercase mt-2 italic animate-pulse">⚠️ Tasa no configurada</p>}
           </div>
           
           <div className="lg:col-span-3 bg-white p-8 rounded-[32px] border border-slate-200 shadow-sm space-y-4">
              <div className="flex justify-between items-center border-b pb-4">
                 <h3 className="text-[10px] font-black uppercase text-slate-500 tracking-widest italic">Caja Chica (Fondo Operativo)</h3>
                 <span className="text-[8px] bg-slate-100 px-2 py-1 rounded-full font-black text-slate-400 uppercase tracking-widest">Apertura vs Cierre</span>
              </div>
              <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
                 <div className="bg-slate-50 p-3 rounded-2xl border border-dashed border-slate-200">
                    <label className="text-[8px] font-black text-slate-400 uppercase">Apertura Bs</label>
                    <p className="text-sm font-black text-slate-500">Bs. {data.pettyCash.bsBase.toLocaleString()}</p>
                 </div>
                 <div className="bg-slate-50 p-3 rounded-2xl border border-dashed border-slate-200">
                    <label className="text-[8px] font-black text-slate-400 uppercase">Apertura $</label>
                    <p className="text-sm font-black text-slate-500">$ {data.pettyCash.usdBase.toLocaleString()}</p>
                 </div>
                 <div className="border-l pl-4 flex flex-col justify-center">
                    <label className="text-[8px] font-black text-blue-600 uppercase">Cierre Bs</label>
                    <input type="text" disabled={isReadOnly} value={data.pettyCash.bsFinal || ''} onChange={(e) => !isReadOnly && setState(prev => ({...prev, pettyCash: {...prev.pettyCash, bsFinal: parseNumberInput(e.target.value)}}))} className="w-full bg-slate-50 border p-2 rounded-xl font-black text-lg outline-none text-right focus:border-blue-500 focus:bg-white" />
                 </div>
                 <div className="flex flex-col justify-center">
                    <label className="text-[8px] font-black text-blue-600 uppercase">Cierre $</label>
                    <input type="text" disabled={isReadOnly} value={data.pettyCash.usdFinal || ''} onChange={(e) => !isReadOnly && setState(prev => ({...prev, pettyCash: {...prev.pettyCash, usdFinal: parseNumberInput(e.target.value)}}))} className="w-full bg-slate-50 border p-2 rounded-xl font-black text-lg outline-none text-right focus:border-blue-500 focus:bg-white" />
                 </div>
              </div>
           </div>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
          <div className="bg-white p-8 rounded-[32px] border border-slate-200 shadow-sm space-y-6">
            <h3 className="text-xs font-black uppercase text-slate-800 italic border-b pb-2">Información del Turno</h3>
            <div className="grid grid-cols-2 gap-4">
              <div>
                <label className="text-[9px] font-black text-slate-400 uppercase block mb-1">Hora Apertura</label>
                <input type="time" disabled={isReadOnly} value={data.metadata.openingTime} onChange={(e) => !isReadOnly && setState(prev => ({...prev, metadata: {...prev.metadata, openingTime: e.target.value}}))} className="w-full bg-slate-50 border rounded-xl p-3 font-black text-sm outline-none focus:border-blue-500" />
              </div>
              <div>
                <label className="text-[9px] font-black text-slate-400 uppercase block mb-1">Hora Cierre</label>
                <input type="time" disabled={isReadOnly} value={data.metadata.closingTime} onChange={(e) => !isReadOnly && setState(prev => ({...prev, metadata: {...prev.metadata, closingTime: e.target.value}}))} className="w-full bg-slate-50 border rounded-xl p-3 font-black text-sm outline-none focus:border-blue-500" />
              </div>
              <div>
                <label className="text-[9px] font-black text-emerald-600 uppercase block mb-1">Tickets Pagados</label>
                <input type="number" disabled={isReadOnly} value={data.metadata.ticketsPaid || ''} onChange={(e) => !isReadOnly && setState(prev => ({...prev, metadata: {...prev.metadata, ticketsPaid: parseInt(e.target.value) || 0}}))} className="w-full bg-emerald-50 border-emerald-100 border rounded-xl p-3 font-black text-sm outline-none focus:bg-white" />
              </div>
              <div>
                <label className="text-[9px] font-black text-rose-600 uppercase block mb-1">Tickets Anulados</label>
                <input type="number" disabled={isReadOnly} value={data.metadata.ticketsVoided || ''} onChange={(e) => !isReadOnly && setState(prev => ({...prev, metadata: {...prev.metadata, ticketsVoided: parseInt(e.target.value) || 0}}))} className="w-full bg-rose-50 border-rose-100 border rounded-xl p-3 font-black text-sm outline-none focus:bg-white" />
              </div>
            </div>
          </div>

          <div className="bg-white p-8 rounded-[32px] border border-slate-200 shadow-sm space-y-6">
            <h3 className="text-xs font-black uppercase text-slate-800 italic border-b pb-2">Personal Asignado</h3>
            <div className="space-y-4">
              <div>
                <label className="text-[9px] font-black text-slate-400 uppercase mb-2 block">Cajeras del Turno</label>
                <div className="flex flex-wrap gap-2">
                  {workers.map(w => (
                    <button key={w.id} disabled={isReadOnly} onClick={() => !isReadOnly && setState(prev => ({...prev, metadata: {...prev.metadata, cashierIds: prev.metadata.cashierIds.includes(w.id) ? prev.metadata.cashierIds.filter(id => id !== w.id) : [...prev.metadata.cashierIds, w.id]}}))} className={`px-3 py-1.5 rounded-full text-[10px] font-black uppercase border transition-all ${data.metadata.cashierIds.includes(w.id) ? 'bg-blue-600 border-blue-700 text-white shadow-md' : 'bg-slate-50 border-slate-200 text-slate-400'}`}>
                      {w.name}
                    </button>
                  ))}
                </div>
                {workers.length === 0 && !isReadOnly && (
                  <p className="text-[8px] font-black text-rose-500 uppercase mt-2 italic">⚠️ Registre personal en la pestaña PERSONAL para asignar cajeras</p>
                )}
              </div>
              <div>
                 <label className="text-[9px] font-black text-slate-400 uppercase mb-2 block">Tripletera del Turno</label>
                 <select disabled={isReadOnly} value={data.metadata.tripleteraId} onChange={(e) => !isReadOnly && setState(prev => ({...prev, metadata: {...prev.metadata, tripleteraId: e.target.value}}))} className="w-full bg-slate-50 border-slate-200 rounded-xl p-3 font-black text-xs uppercase outline-none focus:border-blue-500 cursor-pointer">
                   <option value="">Seleccionar Tripletera</option>
                   {workers.map(w => <option key={w.id} value={w.id}>{w.name}</option>)}
                 </select>
              </div>
            </div>
          </div>
        </div>

        <div className="bg-white rounded-[40px] shadow-sm border border-slate-200 p-8 space-y-6">
          <div className="flex justify-between items-center">
            <h3 className="text-sm font-black uppercase text-slate-800 tracking-widest italic">Control de Tripletas</h3>
            <span className="text-[9px] font-black bg-blue-100 text-blue-700 px-3 py-1 rounded-full uppercase italic tracking-tighter">Jugadas de Respaldo y Comisiones</span>
          </div>
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-4">
            {data.tripletaStats.map(stat => (
              <div key={stat.id} className="bg-slate-50 border border-slate-100 rounded-[24px] p-5 hover:shadow-md transition-shadow">
                 <div className="flex justify-between items-center mb-4">
                   <p className="text-[10px] font-black text-slate-400 uppercase">{stat.label}</p>
                   <span className="text-[8px] font-black text-rose-600 uppercase">Deducción Meta: ${(stat.opened * stat.betAmountPerUnit).toFixed(2)}</span>
                 </div>
                 <div className="grid grid-cols-1 gap-4">
                    <div className="grid grid-cols-2 gap-2">
                      <div className="flex flex-col">
                        <span className="text-[8px] font-black text-slate-400 uppercase mb-1">Cant. Respaldos</span>
                        <input type="text" disabled={isReadOnly} value={stat.opened || ''} onChange={(e) => !isReadOnly && setState(prev => ({...prev, tripletaStats: prev.tripletaStats.map(s => s.id === stat.id ? {...s, opened: parseNumberInput(e.target.value)} : s)}))} className="w-full border p-2 rounded-xl text-center font-black text-sm outline-none bg-white focus:border-blue-500" />
                      </div>
                      <div className="flex flex-col">
                        <span className="text-[8px] font-black text-blue-600 uppercase mb-1">Vendidas</span>
                        <input type="text" disabled={isReadOnly} value={stat.ticketsSold || ''} onChange={(e) => !isReadOnly && setState(prev => ({...prev, tripletaStats: prev.tripletaStats.map(s => s.id === stat.id ? {...s, ticketsSold: parseNumberInput(e.target.value)} : s)}))} className="w-full border p-2 border-blue-200 rounded-xl text-center font-black text-sm outline-none bg-blue-50 text-blue-900 focus:bg-white" />
                      </div>
                    </div>
                    <div className="flex flex-col">
                      <span className="text-[8px] font-black text-emerald-600 uppercase mb-1 text-center">Completas (Comisión Nómina: ${(stat.completed * stat.commissionPerUnit).toFixed(2)})</span>
                      <input type="text" disabled={isReadOnly} value={stat.completed || ''} onChange={(e) => !isReadOnly && setState(prev => ({...prev, tripletaStats: prev.tripletaStats.map(s => s.id === stat.id ? {...s, completed: parseNumberInput(e.target.value)} : s)}))} className="w-full border p-2 border-emerald-200 rounded-xl text-center font-black text-sm outline-none bg-emerald-50 text-emerald-700 focus:bg-white" />
                    </div>
                 </div>
              </div>
            ))}
          </div>
          <div className="pt-4 border-t border-dashed grid grid-cols-1 md:grid-cols-2 gap-4">
            <p className="text-[10px] font-black text-slate-500 uppercase">
              TOTAL JUGADO EN AGENCIA (SE RESTA DE META): <span className="text-rose-600 ml-2 font-mono text-base">-${sum.totalBackingBetsUSD.toFixed(2)}</span>
            </p>
            <p className="text-[10px] font-black text-slate-500 uppercase text-right">
              TOTAL COMISIÓN TRIPLETERA (NO RESTA EN META): <span className="text-emerald-600 ml-2 font-mono text-base">+${sum.tripleteraPayableCommissionUSD.toFixed(2)}</span>
            </p>
          </div>
        </div>

        <div className="bg-white rounded-[40px] shadow-sm border border-slate-200 p-8 space-y-6">
          <h3 className="text-sm font-black uppercase text-slate-800 tracking-widest italic">Inventario Físico (Boletería)</h3>
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            {data.inventory.filter(i => !i.id.startsWith('inc-tt-')).map(item => (
              <div key={item.id} className="bg-slate-50 border border-slate-100 rounded-[24px] p-5 hover:shadow-md transition-shadow">
                 <div className="flex justify-between items-center mb-4">
                   <p className="text-[10px] font-black text-slate-400 uppercase">{item.label}</p>
                   <span className="text-[10px] font-black text-blue-600">PVP: {item.currency === 'USD' ? '$' : 'Bs'}{item.unitPrice}</span>
                 </div>
                 <div className="grid grid-cols-2 gap-4">
                    <div className="flex flex-col">
                      <span className="text-[8px] font-bold text-slate-400 uppercase text-center mb-1">Inicial</span>
                      <input type="text" disabled={true} value={item.initialStock || ''} className="w-full border bg-slate-100 p-2 rounded-xl text-center font-black text-sm outline-none cursor-not-allowed opacity-60" />
                    </div>
                    <div className="flex flex-col">
                      <span className="text-[8px] font-bold text-blue-600 uppercase text-center mb-1">Final (Contar)</span>
                      <input type="text" disabled={isReadOnly} value={item.finalStock || ''} onChange={(e) => !isReadOnly && setState(prev => ({...prev, inventory: prev.inventory.map(i => i.id === item.id ? {...i, finalStock: parseNumberInput(e.target.value)} : i)}))} className="w-full border bg-white p-2 rounded-xl text-center font-black text-sm outline-none focus:border-blue-500" placeholder="0" />
                    </div>
                 </div>
              </div>
            ))}
          </div>
        </div>

        <InputSection title="INGRESOS REPORTADOS" items={incomesToDisplay} onChange={(id, val) => !isReadOnly && setState(prev => ({...prev, incomes: prev.incomes.map(i => i.id === id ? {...i, value: val} : i)}))} accentColor={isVerification ? "bg-rose-800" : "bg-blue-800"} />
        <InputSection title="EGRESOS REPORTADOS" items={data.expenses} onChange={(id, val) => !isReadOnly && setState(prev => ({...prev, expenses: prev.expenses.map(i => i.id === id ? {...i, value: val} : i)}))} accentColor={isVerification ? "bg-rose-900" : "bg-rose-800"} />
        <PaymentSection payments={data.payments} onChange={(id, val) => !isReadOnly && handlePaymentChange(id, val)} isReadOnly={isReadOnly} />
      </div>
    );
  };

  const summary = calculateSummary(state);

  return (
    <div className="min-h-screen bg-slate-50 flex flex-col font-sans selection:bg-blue-100 selection:text-blue-900">
      <header className="bg-slate-900 text-white sticky top-0 z-50 shadow-xl border-b border-white/10">
        <div className="max-w-7xl mx-auto px-6 h-16 flex items-center justify-between">
          <div className="flex items-center gap-3">
            <div className="w-8 h-8 bg-blue-600 rounded-lg rotate-12 flex items-center justify-center">
              <span className="font-black text-white -rotate-12">B</span>
            </div>
            <span className="font-black text-xl italic uppercase tracking-tighter">BetMaster <span className="text-blue-400">Triple J</span></span>
          </div>
          <nav className="flex space-x-1 bg-white/5 p-1 rounded-2xl overflow-x-auto no-scrollbar">
            {(['CIERRE', 'REPORTES', 'VERIFICACION', 'NOMINA', 'PERSONAL', 'CONFIG'] as Tab[]).map(tab => (
              <button key={tab} onClick={() => { setActiveTab(tab); setVerifyingRecordId(null); setAuditText(''); }} className={`px-4 py-2 rounded-xl text-[10px] font-black transition-all ${activeTab === tab ? 'bg-blue-600 text-white shadow-lg scale-105' : 'text-slate-400 hover:text-white hover:bg-white/10'}`}>{tab}</button>
            ))}
          </nav>
        </div>
      </header>

      <div className="bg-white border-b sticky top-16 z-40 shadow-sm">
        <div className="max-w-7xl mx-auto flex flex-col">
          <div className="px-6 py-4 flex justify-between items-center">
            <h2 className="text-lg font-black text-slate-800 uppercase italic flex items-center gap-2">
              <span className="w-2 h-2 rounded-full bg-blue-500"></span>
              Gestión de Turno
            </h2>
            <div className="flex items-center gap-3">
               <div className="flex gap-1">
                  <button onClick={() => navigateWeek(-1)} className="p-2 hover:bg-slate-100 rounded-lg transition-colors">←</button>
                  <button onClick={() => { setCurrentViewDate(new Date()); setSelectedDayDate(todayStr); setActiveTab('CIERRE'); }} className="px-4 py-2 bg-slate-100 text-slate-900 font-black text-[10px] uppercase rounded-lg hover:bg-slate-200 transition-colors">Hoy</button>
                  <button onClick={() => navigateWeek(1)} className="p-2 hover:bg-slate-100 rounded-lg transition-colors">→</button>
               </div>
            </div>
          </div>
          <div className="border-t flex overflow-x-auto custom-scrollbar">
            {weekRange.weekDays.map((day, idx) => {
              const dStr = day.toISOString().split('T')[0];
              const isSelected = selectedDayDate === dStr;
              const hasRec = history.some(r => r.state.metadata.date === dStr);
              return (
                <button key={idx} onClick={() => { setSelectedDayDate(dStr); setVerifyingRecordId(null); setAuditText(''); }} className={`flex-1 min-w-[110px] py-4 px-2 border-r flex flex-col items-center group transition-all relative ${isSelected ? 'bg-blue-600 text-white shadow-inner' : 'hover:bg-slate-50'}`}>
                  <span className={`text-[10px] font-black uppercase ${isSelected ? 'text-white' : 'text-slate-400'}`}>{day.toLocaleDateString('es-ES', { weekday: 'short' })} {day.getDate()}</span>
                  {hasRec && <div className={`mt-1.5 w-1.5 h-1.5 rounded-full ${isSelected ? 'bg-white' : 'bg-emerald-500'} shadow-sm`}></div>}
                </button>
              );
            })}
          </div>
        </div>
      </div>

      <main className="flex-1 max-w-7xl mx-auto w-full p-6">
        {activeTab === 'CIERRE' && !selectedDayRecord && (selectedDayDate === todayStr) && renderClosureView(state, summary, false)}
        
        {activeTab === 'REPORTES' && (
          <div className="space-y-6">
            {selectedDayRecord ? renderClosureView(selectedDayRecord.state, selectedDayRecord.summary, true) : (
              <div className="bg-white rounded-[40px] p-24 text-center border border-dashed border-slate-300">
                 <div className="w-16 h-16 bg-slate-50 rounded-full flex items-center justify-center mx-auto mb-4 border">
                    <span className="text-2xl">📊</span>
                 </div>
                 <p className="font-black uppercase text-xs text-slate-400 italic">No hay registros guardados para el {selectedDayDate}</p>
                 <button onClick={() => { setSelectedDayDate(todayStr); setActiveTab('CIERRE'); }} className="mt-4 px-6 py-2 bg-blue-600 text-white rounded-xl font-black uppercase text-[10px]">Ir a realizar cierre</button>
              </div>
            )}
          </div>
        )}

        {activeTab === 'VERIFICACION' && (
          <div className="space-y-8">
            {!verifyingRecordId ? (
              <div className="bg-white rounded-[40px] shadow-sm border border-slate-200 overflow-hidden">
                <div className="p-8 border-b bg-rose-50/20">
                   <h2 className="text-xl font-black text-rose-900 uppercase italic">Control de Auditoría</h2>
                </div>
                <div className="divide-y divide-slate-100">
                  {history.map(record => (
                    <div key={record.id} className="p-6 flex justify-between items-center hover:bg-slate-50 transition-colors">
                       <div className="flex gap-4 items-center">
                          <div className={`w-10 h-10 rounded-xl flex items-center justify-center font-black text-sm ${Math.abs(record.summary.differenceUSD) > 0.1 ? 'bg-rose-100 text-rose-600' : 'bg-emerald-100 text-emerald-600'}`}>
                            {record.summary.differenceUSD > 0 ? '+' : ''}{record.summary.differenceUSD.toFixed(1)}
                          </div>
                          <div>
                            <p className="font-black text-slate-700 uppercase italic tracking-tight">{record.state.metadata.date}</p>
                            <p className="text-[10px] font-bold text-slate-400 uppercase tracking-widest">Diferencia: ${record.summary.differenceUSD.toFixed(2)}</p>
                          </div>
                       </div>
                       <div className="flex gap-2">
                         <button onClick={() => { generatePDF(record); }} className="px-4 py-2 border rounded-xl font-black uppercase text-[10px] hover:bg-white transition-colors">PDF</button>
                         <button onClick={() => { setVerifyingRecordId(record.id); setState(JSON.parse(JSON.stringify(record.state))); }} className="px-6 py-2 bg-rose-600 text-white rounded-xl font-black uppercase text-[10px] shadow-lg hover:bg-rose-700 transition-all hover:scale-105 active:scale-95">Verificar</button>
                       </div>
                    </div>
                  ))}
                  {history.length === 0 && (
                    <div className="p-12 text-center text-slate-400 font-black uppercase text-xs">Aún no hay cierres procesados</div>
                  )}
                </div>
              </div>
            ) : (
              <div>
                <button onClick={() => { setVerifyingRecordId(null); const saved = localStorage.getItem('bm_current_state'); if (saved) setState(JSON.parse(saved)); }} className="mb-6 text-blue-600 font-black uppercase text-[10px] flex items-center gap-2">← Volver al Listado</button>
                {renderClosureView(state, calculateSummary(state), false, true)}
              </div>
            )}
          </div>
        )}

        {activeTab === 'NOMINA' && (
          <div className="bg-white rounded-[40px] shadow-xl border border-slate-200 overflow-hidden">
             <div className="p-8 bg-slate-900 text-white">
                <h2 className="text-3xl font-black italic uppercase tracking-tighter">Liquidación Semanal</h2>
                <p className="text-slate-400 text-[10px] uppercase font-bold tracking-widest mt-1">Calculado sobre cierres procesados</p>
             </div>
             <div className="overflow-x-auto">
               <table className="w-full text-left">
                  <thead className="bg-slate-50 border-b text-[10px] font-black text-slate-400 uppercase">
                    <tr>
                      <th className="px-8 py-6">Personal</th>
                      <th className="px-8 py-6 text-center">Días Trabajados</th>
                      <th className="px-8 py-6 text-center text-rose-500">Ajustes / Faltantes</th>
                      <th className="px-8 py-6 text-center text-blue-600">Comisiones Acum.</th>
                      <th className="px-8 py-6 text-right">Neto a Liquidar</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {workers.map(w => {
                      const hInWeek = filteredHistory.filter(r => r.state.metadata.cashierIds.includes(w.id));
                      const dInWeek = hInWeek.reduce((sum, r) => sum + (r.summary.differenceUSD > 0.05 ? Math.abs(r.summary.differenceUSD) / r.state.metadata.cashierIds.length : 0), 0);
                      const cInWeek = filteredHistory.filter(r => r.state.metadata.tripleteraId === w.id).reduce((sum, r) => sum + r.summary.tripleteraPayableCommissionUSD, 0);
                      const total = (hInWeek.length * w.dailyRate) - dInWeek + cInWeek;
                      if (hInWeek.length === 0 && cInWeek === 0) return null;
                      return (
                        <tr key={w.id} className="hover:bg-slate-50/50 transition-colors">
                          <td className="px-8 py-6 font-black text-slate-800 uppercase italic">{w.name}</td>
                          <td className="px-8 py-6 text-center font-mono font-bold text-slate-600">{hInWeek.length}</td>
                          <td className="px-8 py-6 text-center text-rose-500 font-mono font-bold">-${dInWeek.toFixed(2)}</td>
                          <td className="px-8 py-6 text-center text-blue-600 font-mono font-bold">+${cInWeek.toFixed(2)}</td>
                          <td className="px-8 py-6 text-right font-black text-2xl font-mono text-slate-900">${total.toFixed(2)}</td>
                        </tr>
                      );
                    })}
                  </tbody>
               </table>
             </div>
          </div>
        )}

        {activeTab === 'PERSONAL' && (
          <div className="grid grid-cols-1 lg:grid-cols-3 gap-8">
            <div className="bg-white p-8 rounded-[40px] shadow-sm border border-slate-200 h-max">
              <h2 className="text-xl font-black mb-6 italic text-slate-900 uppercase">Registrar Nuevo</h2>
              <form onSubmit={(e) => { 
                e.preventDefault(); 
                const fd = new FormData(e.currentTarget); 
                const name = fd.get('name') as string; 
                const rate = parseFloat(fd.get('rate') as string); 
                if (name && rate) { 
                  setWorkers(prev => [...prev, { id: Date.now().toString(), name, dailyRate: rate }]); 
                  e.currentTarget.reset(); 
                  alert("Trabajadora registrada exitosamente.");
                } 
              }} className="space-y-4">
                <div className="space-y-1">
                  <label className="text-[10px] font-black uppercase text-slate-400 ml-2">Nombre Completo</label>
                  <input name="name" type="text" required placeholder="Ej: Maria Perez" className="w-full bg-slate-50 border border-slate-200 p-4 rounded-2xl font-bold uppercase outline-none focus:border-blue-500" />
                </div>
                <div className="space-y-1">
                  <label className="text-[10px] font-black uppercase text-slate-400 ml-2">Sueldo Diario ($)</label>
                  <input name="rate" type="number" step="0.01" required placeholder="0.00" className="w-full bg-slate-50 border border-slate-200 p-4 rounded-2xl font-bold outline-none focus:border-blue-500" />
                </div>
                <button type="submit" className="w-full bg-slate-900 text-white py-4 rounded-2xl font-black uppercase text-xs shadow-lg hover:bg-slate-800 transition-all active:scale-95">Guardar Personal</button>
              </form>
            </div>
            <div className="lg:col-span-2 bg-white rounded-[40px] shadow-sm border border-slate-200 overflow-hidden">
               <div className="p-6 border-b bg-slate-50">
                  <h3 className="text-xs font-black uppercase text-slate-500 tracking-widest">Nómina de Empleados</h3>
               </div>
               <table className="w-full text-left">
                  <tbody className="divide-y divide-slate-100">
                    {workers.map(w => (
                      <tr key={w.id} className="hover:bg-slate-50 transition-colors">
                        <td className="px-8 py-5 font-bold uppercase text-slate-700">{w.name}</td>
                        <td className="px-8 py-5 font-mono text-blue-600 font-black">${w.dailyRate.toFixed(2)} / día</td>
                        <td className="px-8 py-5 text-right"><button onClick={() => { if(confirm(`¿Eliminar a ${w.name}?`)) setWorkers(prev => prev.filter(x => x.id !== w.id)) }} className="text-rose-500 font-black uppercase text-[10px] px-4 py-2 hover:bg-rose-50 rounded-lg transition-colors">Eliminar</button></td>
                      </tr>
                    ))}
                    {workers.length === 0 && (
                      <tr><td className="p-12 text-center text-slate-400 font-black uppercase text-xs">Sin personal registrado</td></tr>
                    )}
                  </tbody>
               </table>
            </div>
          </div>
        )}

        {activeTab === 'CONFIG' && (
          <div className="space-y-8 animate-in slide-in-from-bottom-4 duration-500">
            <div className="bg-white rounded-[40px] shadow-sm border border-slate-200 p-8">
              <h2 className="text-xl font-black text-slate-900 uppercase italic mb-8">Gestión de Fondos Iniciales</h2>
              <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
                <div className="bg-slate-50 p-6 rounded-3xl border border-slate-200">
                  <label className="text-[10px] font-black uppercase mb-2 block">Base de Caja Chica (Bs.)</label>
                  <input type="number" value={configPettyCash.bs} onChange={(e) => setConfigPettyCash(prev => ({...prev, bs: parseFloat(e.target.value) || 0}))} className="w-full p-4 rounded-2xl font-black text-lg outline-none border border-slate-200 bg-white focus:border-blue-500" />
                </div>
                <div className="bg-slate-50 p-6 rounded-3xl border border-slate-200">
                  <label className="text-[10px] font-black uppercase mb-2 block">Base de Caja Chica ($)</label>
                  <input type="number" value={configPettyCash.usd} onChange={(e) => setConfigPettyCash(prev => ({...prev, usd: parseFloat(e.target.value) || 0}))} className="w-full p-4 rounded-2xl font-black text-lg outline-none border border-slate-200 bg-white focus:border-blue-500" />
                </div>
              </div>
            </div>

            <div className="bg-white rounded-[40px] shadow-sm border border-slate-200 p-8">
              <h2 className="text-xl font-black text-slate-900 uppercase italic mb-8">Administración de Inventario y PVP</h2>
              <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-6">
                {state.inventory.map(item => (
                  <div key={item.id} className="bg-slate-50 p-6 rounded-3xl border border-slate-200 hover:shadow-md transition-all">
                    <label className="text-[10px] font-black text-slate-500 uppercase block mb-3 border-b border-slate-200 pb-1">{item.label}</label>
                    <div className="space-y-3">
                       <div>
                         <span className="text-[8px] font-bold text-slate-400 uppercase block mb-1">Precio Unitario (PVP)</span>
                         <input type="number" value={item.unitPrice || ''} onChange={(e) => setState(prev => ({...prev, inventory: prev.inventory.map(i => i.id === item.id ? {...i, unitPrice: parseFloat(e.target.value) || 0} : i)}))} className="w-full bg-white border border-slate-200 p-2 rounded-xl font-black text-right outline-none text-xs focus:border-blue-500" placeholder="0.00" />
                       </div>
                       {!item.id.startsWith('inc-tt-') && (
                         <div>
                           <span className="text-[8px] font-bold text-blue-500 uppercase block mb-1">Stock de Inicio</span>
                           <input type="number" value={item.initialStock || ''} onChange={(e) => setState(prev => ({...prev, inventory: prev.inventory.map(i => i.id === item.id ? {...i, initialStock: parseFloat(e.target.value) || 0, finalStock: parseFloat(e.target.value) || 0} : i)}))} className="w-full bg-blue-50 border border-blue-100 p-2 rounded-xl font-black text-right outline-none text-xs text-blue-700 focus:bg-white" placeholder="0" />
                         </div>
                       )}
                    </div>
                  </div>
                ))}
              </div>
            </div>
          </div>
        )}
      </main>

      {(activeTab === 'CIERRE' || verifyingRecordId) && (
        <div className="fixed bottom-0 left-0 right-0 bg-white/95 backdrop-blur-2xl border-t border-slate-200 shadow-[0_-20px_50px_-12px_rgba(0,0,0,0.1)] z-40 p-6 animate-in slide-in-from-bottom-full duration-500">
           <div className="max-w-7xl mx-auto grid grid-cols-2 md:grid-cols-5 lg:grid-cols-6 gap-4 items-center">
              <div className="border-r border-slate-100 hidden lg:block uppercase font-black text-[8px] text-slate-400">
                Venta Bruta Total
                <div className="flex flex-col">
                  <span className="text-blue-600 text-[10px]">Bs. {summary.totalIncomeBs.toLocaleString()}</span>
                  <span className="text-slate-800 font-black text-base">$ {summary.totalIncomeUSD.toFixed(2)}</span>
                </div>
              </div>
              
              <div className="border-r border-slate-100 uppercase font-black text-[8px] text-rose-500">Deducción Respaldos<p className="text-lg font-mono font-black">-${summary.totalBackingBetsUSD.toFixed(2)}</p></div>
              
              <div className="border-r border-slate-100 uppercase font-black text-[8px] text-emerald-600">Comisión Acum.<p className="text-lg font-mono font-black">+${summary.tripleteraPayableCommissionUSD.toFixed(2)}</p></div>
              
              <div className="border-r border-slate-100 uppercase font-black text-[8px] text-slate-900">Meta en Efectivo<p className="text-xl font-mono text-slate-900 font-black">${summary.netIncomeUSD.toFixed(2)}</p></div>
              
              <div className={`p-3 rounded-2xl border transition-colors duration-500 ${getDiffColorClass(summary.differenceUSD, 'border')}`}>
                <span className="text-[8px] font-black uppercase opacity-70">Balance de Caja</span>
                <p className={`text-xl font-black font-mono ${getDiffColorClass(summary.differenceUSD)}`}>${summary.differenceUSD.toFixed(2)}</p>
              </div>
              
              <button onClick={() => {
                if (verifyingRecordId) { saveVerification(); return; }
                
                // Si hay trabajadores registrados pero no hay ninguno seleccionado para el turno
                if (workers.length > 0 && state.metadata.cashierIds.length === 0) {
                  alert("Error: Debe seleccionar quién está de turno hoy en la sección 'Personal Asignado'.");
                  return;
                }

                if (confirm(`¿Confirma que desea finalizar y procesar el cierre para el día ${selectedDayDate}?`)) {
                  try {
                    const sum = calculateSummary(state);
                    const record: ClosureRecord = { 
                      id: Date.now().toString(), 
                      state: JSON.parse(JSON.stringify(state)), 
                      originalState: JSON.parse(JSON.stringify(state)), 
                      summary: sum, 
                      timestamp: new Date().toLocaleString() 
                    };
                    
                    setHistory(prev => [...prev, record]);
                    
                    const newState = { 
                      ...INITIAL_STATE, 
                      exchangeRate: state.exchangeRate, 
                      pettyCash: {
                        ...INITIAL_STATE.pettyCash,
                        bsBase: state.pettyCash.bsFinal,
                        usdBase: state.pettyCash.usdFinal,
                      },
                      inventory: state.inventory.map(i => ({ 
                        ...i, 
                        initialStock: i.finalStock, 
                        finalStock: i.finalStock 
                      })), 
                      metadata: { ...INITIAL_STATE.metadata, date: todayStr } 
                    };
                    
                    setState(newState);
                    // Cambiar a la pestaña de reportes para que el usuario vea que se generó
                    setActiveTab('REPORTES');
                    alert("Cierre procesado exitosamente.");
                  } catch (err) {
                    console.error("Error al procesar cierre:", err);
                    alert("Hubo un error inesperado al procesar el cierre.");
                  }
                }
              }} className={`col-span-2 md:col-span-1 h-14 ${verifyingRecordId ? 'bg-rose-700 hover:bg-rose-800' : 'bg-slate-900 hover:bg-blue-600'} text-white rounded-2xl font-black uppercase text-[10px] shadow-xl transition-all active:scale-95`}>
                {verifyingRecordId ? 'Guardar Cambios' : 'Procesar Cierre'}
              </button>
           </div>
        </div>
      )}
    </div>
  );
};

export default App;
