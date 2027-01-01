// briefing.handlers.js
import { getBotConfig, io } from "./server.js";
import { getWeatherText, naturalizeWeatherText } from "./weather.js";
import { listTasks } from "./tasks.store.js";
import { listShoppingItems, SHOPPING_CATEGORIES } from "./shopping.store.js";
import { recallFacts, listAllFacts } from "./memory.store.js";

const CATEGORY_LABEL = {
  alimentacion: "🍎 Alimentación",
  bebidas: "🥤 Bebidas",
  limpieza: "🧽 Limpieza",
  higiene: "🧴 Higiene",
  bricolaje: "🔧 Bricolaje",
  hogar: "🏠 Hogar",
  mascotas: "🐾 Mascotas",
  otros: "📦 Otros",
};

const CATEGORY_ORDER = [
  "alimentacion", "bebidas", "limpieza", "higiene",
  "bricolaje", "hogar", "mascotas", "otros",
];

const PRIORITY_ORDER = { alta: 0, media: 1, baja: 2 };
const PRIORITY_ICON = { alta: "🔴", media: "🟡", baja: "🟢" };

function getDayGreeting(date = new Date()) {
  const h = date.getHours();
  if (h < 12) return "Buenos días";
  if (h < 20) return "Buenas tardes";
  return "Buenas noches";
}

function getTodayText(date = new Date()) {
  return date.toLocaleDateString("es-ES", {
    weekday: "long",
    day: "numeric",
    month: "long",
  });
}

function getTodayKey(date = new Date()) {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, "0");
  const d = String(date.getDate()).padStart(2, "0");
  return `${y}-${m}-${d}`;
}

/**
 * Filtra los recordatorios de hoy (según `date` en formato ISO o similar).
 * Como reminders.js guarda `date` como Date, la comparamos contra hoy.
 */
function getTodayReminders(reminders, date = new Date()) {
  const todayKey = getTodayKey(date);
  return reminders
    .filter(r => r.type === "reminder")
    .filter(r => {
      const d = new Date(r.date);
      return getTodayKey(d) === todayKey;
    })
    .sort((a, b) => new Date(a.date).getTime() - new Date(b.date).getTime());
}

function formatReminderTime(dateString) {
  const d = new Date(dateString);
  const hh = String(d.getHours()).padStart(2, "0");
  const mm = String(d.getMinutes()).padStart(2, "0");
  return `${hh}:${mm}`;
}

export async function composeBriefing() {
  const config = await getBotConfig();
  const now = new Date();

  const partes = [];

  // 1) Saludo + fecha
  partes.push(`${getDayGreeting(now)}. Hoy es ${getTodayText(now)}.`);

  // 2) Clima de hoy
  try {
    const weatherRaw = await getWeatherText("hoy");
    const weatherText = naturalizeWeatherText(weatherRaw, "hoy");
    if (weatherText) partes.push(`🌤️ ${weatherText}`);
  } catch (e) {
    console.warn("[briefing] No se pudo obtener el clima:", e.message);
  }

  // 3) Recordatorios de hoy
  // Importa los reminders ya cargados en memoria
  let remindersModule;
  try {
    remindersModule = await import("./reminders.js");
    // Si reminders.js no expone la lista, tendrás que exponerla
    // Ej: export function getAllReminders() { return reminders; }
    const all = remindersModule.getAllReminders?.() || [];
    const today = getTodayReminders(all, now);
    if (today.length > 0) {
      partes.push(`⏰ Recordatorios para hoy (${today.length}):`);
      for (const r of today) {
        partes.push(`  • ${formatReminderTime(r.date)} — ${r.message}`);
      }
    }
  } catch (e) {
    console.warn("[briefing] No se pudieron leer recordatorios:", e.message);
  }

  // 4) Tareas pendientes
  try {
    const tasks = listTasks({ filter: "pendientes" });
    if (tasks.length > 0) {
      const sorted = tasks
        .slice()
        .sort((a, b) => (PRIORITY_ORDER[a.priority] ?? 1) - (PRIORITY_ORDER[b.priority] ?? 1))
        .slice(0, 5);
      const extra = tasks.length > 5 ? ` (+${tasks.length - 5} más)` : "";
      partes.push(`✅ Tareas pendientes (${tasks.length})${extra}:`);
      for (const t of sorted) {
        const icon = PRIORITY_ICON[t.priority] || "🟡";
        const due = t.dueDate ? ` (para ${t.dueDate})` : "";
        partes.push(`  ${icon} ${t.title}${due}`);
      }
    }
  } catch (e) {
    console.warn("[briefing] No se pudieron leer tareas:", e.message);
  }

  // 5) Lista de la compra
  try {
    const items = listShoppingItems({ includeDone: false });
    if (items.length > 0) {
      partes.push(`🛒 Lista de la compra (${items.length}):`);
      const grouped = {};
      for (const it of items) {
        const c = it.category || "otros";
        (grouped[c] = grouped[c] || []).push(it);
      }
      for (const cat of CATEGORY_ORDER) {
        if (!grouped[cat]?.length) continue;
        const label = CATEGORY_LABEL[cat] || cat;
        const names = grouped[cat].map(it => it.name).join(", ");
        partes.push(`  ${label}: ${names}`);
      }
    }
  } catch (e) {
    console.warn("[briefing] No se pudo leer la lista de la compra:", e.message);
  }

  // 6) Si no hay nada relevante (ni tareas, ni recordatorios, ni shopping)
  const hayContenido =
    partes.some(p => p.startsWith("⏰")) ||
    partes.some(p => p.startsWith("✅")) ||
    partes.some(p => p.startsWith("🛒"));

  if (!hayContenido) {
    partes.push("No tienes tareas, recordatorios ni compras pendientes. ¡Día tranquilo!");
  }

  return partes.join("\n");
}

// ---------- Handler para la tool ----------
export async function handleGetBriefing(_args, _ctx) {
  return await composeBriefing();
}

// ---------- Cron / scheduler ----------
let briefingTimer = null;
let lastFiredKey = null;

/**
 * Comprueba cada minuto si es la hora del briefing.
 * Se ejecuta en el proceso principal.
 * Emite por io y lee por TTS.
 */
export function startBriefingScheduler({ generateAndPlayAudio, addChatMessage }) {
  if (briefingTimer) clearInterval(briefingTimer);

  briefingTimer = setInterval(async () => {
    try {
      const config = await getBotConfig();
      const enabled = config?.briefing_enabled !== false; // por defecto true
      if (!enabled) return;

      const targetHour = Number.isInteger(config?.briefing_hour)
        ? config.briefing_hour
        : 8;

      const now = new Date();
      const todayKey = getTodayKey(now);

      // Solo disparar a la hora exacta y una vez al día
      if (now.getHours() !== targetHour || now.getMinutes() !== 0) return;
      if (lastFiredKey === todayKey) return;

      lastFiredKey = todayKey;

      const texto = await composeBriefing();
      console.log("[briefing] Enviando briefing matutino");

      // Enviar al chat
      io.emit("new_message", {
        sender: "bot",
        text: texto,
        timestamp: Date.now(),
      });

      // Guardar en historial si lo usas
      try {
        addChatMessage("bot", texto);
      } catch (e) {
        console.warn("[briefing] No se pudo guardar en historial:", e.message);
      }

      // Leer por voz
      try {
        await generateAndPlayAudio(texto);
      } catch (e) {
        console.warn("[briefing] TTS falló:", e.message);
      }

    } catch (e) {
      console.error("[briefing] Error en scheduler:", e);
    }
  }, 60 * 1000); // cada minuto
}

export function stopBriefingScheduler() {
  if (briefingTimer) {
    clearInterval(briefingTimer);
    briefingTimer = null;
  }
}