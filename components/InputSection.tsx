
import React, { useState, useEffect } from 'react';
import { EntryItem } from '../types';

interface InputSectionProps {
  title: string;
  items: EntryItem[];
  onChange: (id: string, value: number) => void;
  accentColor: string;
  customHighlight?: (id: string, value: number) => string;
}

const InputSection: React.FC<InputSectionProps> = ({ title, items, onChange, accentColor, customHighlight }) => {
  const [localValues, setLocalValues] = useState<Record<string, string>>({});

  useEffect(() => {
    const newValues: Record<string, string> = {};
    items.forEach(item => {
      newValues[item.id] = item.value === 0 ? '' : item.value.toString();
    });
    setLocalValues(newValues);
  }, [items]);

  const handleInputChange = (id: string, val: string) => {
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
      <div className={`px-6 py-4 ${accentColor} text-white font-black text-sm tracking-widest flex justify-between items-center uppercase italic`}>
        <span>{title}</span>
      </div>
      <div className="p-6 grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
        {items.map((item) => {
          const highlight = customHighlight ? customHighlight(item.id, item.value) : "";
          return (
            <div key={item.id} className={`group flex flex-col space-y-1.5 ${item.isAutoCalculated ? 'opacity-90' : ''}`}>
              <label className={`text-[10px] font-black uppercase tracking-wider transition-colors ${item.isAutoCalculated ? 'text-blue-600' : 'text-slate-500 group-hover:text-blue-900'}`}>
                {item.label}
                {item.isAutoCalculated && <span className="ml-2 text-[8px] bg-blue-100 text-blue-700 px-1.5 py-0.5 rounded-full uppercase">Cálculo Auto</span>}
                <span className={`ml-1 text-[9px] px-1.5 py-0.5 rounded-md font-bold ${item.currency === 'USD' ? 'bg-blue-100 text-blue-700' : 'bg-slate-100 text-slate-600'}`}>
                  {item.currency}
                </span>
              </label>
              <div className="relative">
                <input
                  type="text"
                  inputMode="decimal"
                  autoComplete="off"
                  disabled={item.isAutoCalculated}
                  className={`w-full px-4 py-3 border rounded-2xl transition-colors outline-none text-right font-mono text-lg font-black ${
                    highlight ? highlight : (
                    item.isAutoCalculated 
                      ? 'bg-blue-50/50 border-blue-100 text-blue-700' 
                      : 'bg-slate-50 border-slate-200 focus:bg-white focus:border-blue-500'
                    )
                  }`}
                  value={localValues[item.id] || ''}
                  placeholder="0.00"
                  onChange={(e) => handleInputChange(item.id, e.target.value)}
                />
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
};

export default InputSection;
