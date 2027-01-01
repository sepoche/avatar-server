import fs from "fs";
import {enviarOrdenHA} from './homeassistant.js';
import {generateAndPlayAudio, setState, io} from './server.js'
import { addChatMessage } from "./chatHistory.js";

export const alarm = {
    estado: "desarmada", // desarmada, armada, disparada, entrada, salida, exterior
    codigo: "0153", // elige un código de 4 dígitos
    tiempoEntrada: 90,
    tiempoSalida: 30,
    ultimoSensor: null,
    temporizador: null
};

export function EventoDeSensor(sensor, zona, estado) {

    // 1. Alarma desarmada → ignorar
    if (alarm.estado === "desarmada") {
        console.log("Alarma desarmada, ignorando evento");
        return;
    }

    // 2. Alarma en modo exterior
    if (alarm.estado === "exterior") {

        // Si el sensor es interior → ignorar
        if (zona === "interior") {
            console.log("Zona interior, ignorando evento");
            return;
        }

        // Si el sensor es exterior → tratar como alarma armada
        if (zona === "exterior") {
            return activarEntrada(sensor);
        }
    }

    // 3. Alarma armada → activar entrada
    if (alarm.estado === "armada") {
        return activarEntrada(sensor);
    }

    // 4. Ya está en tiempo de entrada
    if (alarm.estado === "entrada") {
        console.log("Ya estamos en tiempo de entrada");
        return;
    }
}

function activarEntrada(sensor) {
    console.log("Sensor activado con alarma armada:", sensor);

    alarm.estado = "entrada";

    const botText = `He detectado movimiento en ${sensor}. Introduce el código para desarmar.`;

    setState('speaking');

    io.emit("new_message", { 
        sender: "bot", 
        text: botText, 
        timestamp: Date.now() 
    });

    addChatMessage("bot", botText);

    io.emit('speech-update', botText);
    generateAndPlayAudio(botText);

    io.emit("show-keypad", {
        motivo: "alarma",
        sensor: sensor,
        tiempo: alarm.tiempoEntrada
    });

    // Iniciar cuenta atrás
    alarm.temporizador = setTimeout(() => {
        if (alarm.estado === "entrada") {
            dispararAlarma();
        }
    }, alarm.tiempoEntrada * 1000);
}


async function dispararAlarma() {
    alarm.estado = "disparada";

          const botText = ("¡Alerta! Intruso detectado en " + alarm.ultimoSensor);
        
          // Estado interno
          setState('speaking');
        
          // Emitir mensaje al chat
          io.emit("new_message", { 
            sender: "bot", 
            text: botText, 
            timestamp: Date.now() 
          });
        
          addChatMessage("bot", botText);
        
          // TTS
          io.emit('speech-update', botText);
          generateAndPlayAudio(botText);

          setState('alarm')

          await fetch("http://localhost:3001/api/send-notification", {
             method: "POST",
             headers: { "Content-Type": "application/json" },
             body: JSON.stringify({
                title: "🚨 Alarma disparada",
                body: ("¡Alerta! Intruso detectado en " + alarm.ultimoSensor)
             })
          });



    // Orden a Home Assistant: encender sirena
    enviarOrdenHA("switch.turn_on", "switch.sirena");

    // Orden a Home Assistant: luces rojas
    enviarOrdenHA("light.turn_on", "light.salon", { color_name: "red", brightness: 255 });
}

