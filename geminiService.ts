
import { GoogleGenAI } from "@google/genai";
import { SummaryData, ClosureState } from "./types";

// Always initialize GoogleGenAI with the API key from process.env.API_KEY as a named parameter
const ai = new GoogleGenAI({ apiKey: process.env.API_KEY });

export const getSmartAudit = async (summary: SummaryData, state: ClosureState) => {
  try {
    // Fixed: Corrected property access. ClosureMetadata uses cashierIds (array) and tripleteraId.
    const prompt = `
      Actúa como un auditor senior de centros de apuestas. Analiza el siguiente cierre de caja:
      
      DATOS DEL TURNO:
      - Fecha: ${state.metadata.date}
      - Cajeras (IDs): ${state.metadata.cashierIds.join(', ')}
      - Tripletera (ID): ${state.metadata.tripleteraId}
      - Horario: ${state.metadata.openingTime} a ${state.metadata.closingTime}
      - Tasa del día: ${state.exchangeRate} Bs/$
      
      RESUMEN FINANCIERO (USD):
      - Ingresos Totales: $${summary.totalIncomeUSD.toFixed(2)}
      - Egresos Totales (Premios/Gastos): $${summary.totalExpenseUSD.toFixed(2)}
      - Ventas Tripletas: $${summary.tripletaSalesUSD.toFixed(2)}
      - Comisión Tripletera (${state.metadata.tripletaCommissionRate}%): $${summary.tripletaCommissionUSD.toFixed(2)}
      - Saldo Neto Esperado (después de comisión): $${summary.netIncomeUSD.toFixed(2)}
      - Reportado en Caja: $${summary.totalPaymentsUSD.toFixed(2)}
      - Diferencia: $${summary.differenceUSD.toFixed(2)}

      Proporciona un breve análisis (máximo 3 párrafos) en español sobre la eficiencia del turno, si la diferencia es aceptable y si la relación ventas/comisión es coherente.
    `;

    const response = await ai.models.generateContent({
      model: 'gemini-3-flash-preview',
      contents: prompt,
    });

    // Accessing .text as a property as required by the latest @google/genai SDK
    return response.text;
  } catch (error) {
    console.error("Gemini Error:", error);
    return "No se pudo generar la auditoría inteligente en este momento.";
  }
};
