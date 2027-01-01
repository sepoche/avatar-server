// briefing.tools.js
export const briefingTools = [
  {
    type: "function",
    function: {
      name: "get_briefing",
      description: `Devuelve el resumen del día: clima, recordatorios de hoy, tareas pendientes y lista de la compra.

USAR CUANDO el usuario dice: "dame el briefing", "resumen del día", "qué tengo hoy", "qué hay para hoy", "resumen matutino", "qué me espera hoy".`,
      parameters: {
        type: "object",
        properties: {},
        required: []
      }
    }
  }
];