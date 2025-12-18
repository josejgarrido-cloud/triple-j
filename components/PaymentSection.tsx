
import React, { useState, useEffect } from 'react';
import { PaymentMethod } from '../types';

interface PaymentSectionProps {
  payments: PaymentMethod[];
  onChange: (id: string, value: number) => void;
  customHighlight?: (id: string, value: number) => string;
  isReadOnly?: boolean;
}

const PaymentSection: React.FC<PaymentSectionProps> = ({ payments, onChange, customHighlight, isReadOnly }) => {
  // Local state to handle string input and avoid decimal jumping issues
  const [localValues, setLocalValues] = useState<Record<string, string>>({});

  useEffect(() => {
    const newValues: Record<string, string> = {};
    payments.forEach(p => {
      newValues[p.id] = p.value === 0 ? '' : p.value.toString();
    });
    setLocalValues(newValues);
  }, [payments]);

  const handleInputChange = (id: string, val: string) => {
    if (isReadOnly) return;
    const cleanVal = val.replace(/[^0-9.]/g, '');
    setLocalValues(prev => ({ ...prev, [id]: cleanVal }));
    
    if (cleanVal !== '' && cleanVal !== '.') {
      onChange(id, parseFloat(cleanVal));
    } else {
      onChange(id, 0);
    }
  };

  return (
    <div className="bg-white rounded-[32px] shadow-sm border border-slate-200 overflow-hidden">
      <div className={`px-6 py-4 ${isReadOnly ? 'bg-slate-700' : 'bg-blue-900'} text-white font-black text-sm tracking-widest uppercase italic`}>
        CUADRE DE CAJA (MÉTODOS DE PAGO)
      </div>
      <div className="p-6 grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-6">
        {payments.map((pm) => {
          const highlight = customHighlight ? customHighlight(pm.id, pm.value) : "";
          return (
            <div key={pm.id} className="flex flex-col space-y-1.5">
              <label className={`text-[10px] font-black uppercase tracking-wider ${pm.isDeduction ? 'text-rose-600' : 'text-slate-500'}`}>
                {pm.label}
                <span className="ml-1 text-[9px] px-1.5 py-0.5 bg-slate-100 rounded-md text-slate-600 font-bold">
                  {pm.currency}
                </span>
              </label>
              <div className="relative">
                <span className={`absolute left-4 top-1/2 -translate-y-1/2 text-sm font-black ${pm.isDeduction ? 'text-rose-400' : 'text-slate-300'}`}>
                  {pm.isDeduction ? '-' : (pm.currency === 'USD' ? '$' : 'Bs')}
                </span>
                <input
                  type="text"
                  inputMode="decimal"
                  autoComplete="off"
                  disabled={isReadOnly}
                  className={`w-full pl-10 pr-4 py-3 border rounded-2xl transition-colors outline-none text-right font-mono text-lg font-black ${
                    highlight ? highlight : (
                      isReadOnly ? 'bg-slate-100 border-slate-200 text-slate-500' : 'bg-slate-50 border-slate-200 focus:bg-white focus:border-blue-500'
                    )
                  } ${pm.isDeduction && !highlight ? 'text-rose-600' : (!highlight ? 'text-blue-900' : '')}`}
                  value={localValues[pm.id] || ''}
                  placeholder="0.00"
                  onChange={(e) => handleInputChange(pm.id, e.target.value)}
                />
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
};

export default PaymentSection;
