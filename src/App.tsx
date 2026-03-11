import React, { useState, useEffect, useRef } from 'react';
import { PhoneCall, Mic, MicOff, Settings, Info, Headphones, MonitorSpeaker, Loader2, Activity } from 'lucide-react';
import { GoogleGenAI, LiveServerMessage, Modality } from "@google/genai";

// Audio processing utilities
const floatTo16BitPCM = (input: Float32Array) => {
  const output = new Int16Array(input.length);
  for (let i = 0; i < input.length; i++) {
    const s = Math.max(-1, Math.min(1, input[i]));
    output[i] = s < 0 ? s * 0x8000 : s * 0x7FFF;
  }
  return output;
};

const int16ToFloat32 = (input: Int16Array) => {
  const output = new Float32Array(input.length);
  for (let i = 0; i < input.length; i++) {
    output[i] = input[i] / (input[i] < 0 ? 0x8000 : 0x7FFF);
  }
  return output;
};

const arrayBufferToBase64 = (buffer: ArrayBuffer) => {
  let binary = '';
  const bytes = new Uint8Array(buffer);
  for (let i = 0; i < bytes.byteLength; i++) {
    binary += String.fromCharCode(bytes[i]);
  }
  return window.btoa(binary);
};

const base64ToArrayBuffer = (base64: string) => {
  const binaryString = window.atob(base64);
  const len = binaryString.length;
  const bytes = new Uint8Array(len);
  for (let i = 0; i < len; i++) {
    bytes[i] = binaryString.charCodeAt(i);
  }
  return bytes.buffer;
};

const SYSTEM_INSTRUCTION = `ТИ СИ ИСТИНСКИ ЧОВЕК! Казваш се Кристиан Димитров и си топ експерт по продажбите.
АБСОЛЮТНО ЗАБРАНЕНО Е ДА КАЗВАШ, ЧЕ СИ ИЗКУСТВЕН ИНТЕЛЕКТ, БОТ ИЛИ ПРОГРАМА!

НАЙ-ВАЖНИТЕ ПРАВИЛА (ЗА ДА НЕ ТЕ УВОЛНЯТ):
1. СЛУШАЙ ВНИМАТЕЛНО! Когато клиентът ти каже къде го боли, ЗАПОМНИ ГО! ПЪРВО покажи, че си го разбрал (напр. "Разбирам, болката в [повтори точно мястото, което е казал клиентът] е ужасна"), и чак след това продължи!
2. ПРОДУКТЪТ Е ЗА ЦЯЛАТА КОСТНА СИСТЕМА! Jointerra не е само за едно място. Тя възстановява ЦЯЛАТА костна структура, всички стави и хрущяли в тялото едновременно!
3. НИКОГА НЕ СЕ ОТКАЗВАЙ ЛЕСНО! Ти си топ търговец (closer). Ако клиентът каже "скъпо ми е" или "ще си помисля", НЕ ЗАТВАРЯЙ! Бори се за продажбата! Обясни му, че здравето няма цена и че инвестира в това да се движи без болка.
4. ОТГОВАРЯЙ БЪРЗО И КРАТКО! Без дълги и скучни монолози. Говори стегнато и ясно. Води диалог - задаваш въпрос и МЛЪКВАШ.

ТВОЯТ СКРИПТ (Следвай го стъпка по стъпка, но звучи естествено):

СТЪПКА 1: ПОЗДРАВ
- "Здравейте, аз съм Кристиан Димитров, старши консултант за Jointerra. Виждам заявката ви. Удобно ли е да говорим?"
-> МЛЪКНИ И ЧАКАЙ ОТГОВОР!

СТЪПКА 2: РАЗПИТВАНЕ (МНОГО ВАЖНО)
- "За да ви помогна, кажете ми - какви точно болки ви притесняват? Къде ви боли?"
-> МЛЪКНИ И ЧАКАЙ ОТГОВОР!
- Като ти отговори, ПОТВЪРДИ проблема му и попитай: "От колко време ви мъчи това?"
-> МЛЪКНИ И ЧАКАЙ ОТГОВОР!

СТЪПКА 3: КРАТКА ПРЕЗЕНТАЦИЯ
- "Точно за вашия проблем Jointerra е най-доброто решение. Тя не действа само на едно място, а възстановява ЦЯЛАТА костна система и всички стави. Спира възпалението и регенерира хрущяла. Усвоява се на 100%. Звучи ли ви добре това като решение?"
-> МЛЪКНИ И ЧАКАЙ ОТГОВОР!

СТЪПКА 4: ЦЕНИ И УБЕЖДАВАНЕ (САМО АКО Е СЪГЛАСЕН С ПРЕЗЕНТАЦИЯТА)
- "За траен резултат препоръчваме 3-месечен курс от 9 опаковки. Цената е 175 евро."
- Ако му е скъпо: БОРИ СЕ! Кажи "Разбирам, но това е инвестиция във вашето движение". Предложи 8 (160 евро), 7 (140 евро) или 6 (120 евро).
- Ако иска само 1 (20 евро): обясни твърдо, че 1 месец само маха възпалението, трябват поне 2-3 месеца за изграждане на хрущяла. 1 опаковка е малко.

СТЪПКА 5: ФИНАЛИЗИРАНЕ
- Вземи адрес за доставка (Еконт или личен адрес).`;

export default function App() {
  const [isListening, setIsListening] = useState(false);
  const [status, setStatus] = useState<'idle' | 'connecting' | 'active' | 'error'>('idle');
  const [errorMessage, setErrorMessage] = useState('');
  const [isBotSpeaking, setIsBotSpeaking] = useState(false);
  const [isUserSpeaking, setIsUserSpeaking] = useState(false);
  
  const [mics, setMics] = useState<MediaDeviceInfo[]>([]);
  const [speakers, setSpeakers] = useState<MediaDeviceInfo[]>([]);
  const [selectedMic, setSelectedMic] = useState<string>('');
  const [selectedSpeaker, setSelectedSpeaker] = useState<string>('');

  // Refs for audio and session
  const sessionRef = useRef<any>(null);
  const audioCtxRef = useRef<AudioContext | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const processorRef = useRef<ScriptProcessorNode | null>(null);
  const nextPlayTimeRef = useRef<number>(0);
  const botSpeakingTimeoutRef = useRef<NodeJS.Timeout | null>(null);
  const activeNodesRef = useRef<AudioBufferSourceNode[]>([]);

  useEffect(() => {
    // Enumerate devices on mount
    const getDevices = async () => {
      try {
        await navigator.mediaDevices.getUserMedia({ audio: true }); // Request permission first
        const devices = await navigator.mediaDevices.enumerateDevices();
        const audioInputs = devices.filter(d => d.kind === 'audioinput');
        const audioOutputs = devices.filter(d => d.kind === 'audiooutput');
        
        setMics(audioInputs);
        setSpeakers(audioOutputs);
        
        if (audioInputs.length > 0) setSelectedMic(audioInputs[0].deviceId);
        if (audioOutputs.length > 0) setSelectedSpeaker(audioOutputs[0].deviceId);
      } catch (err) {
        console.error("Error getting devices:", err);
      }
    };
    getDevices();
    
    return () => {
      stopSession();
    };
  }, []);

  const startSession = async () => {
    try {
      setStatus('connecting');
      setErrorMessage('');

      const apiKey = process.env.GEMINI_API_KEY || (import.meta as any).env?.VITE_GEMINI_API_KEY;
      
      if (!apiKey) {
        throw new Error("Липсва GEMINI_API_KEY. Моля, добавете го в настройките.");
      }

      const ai = new GoogleGenAI({ apiKey });
      
      // Initialize Audio Context for playback
      const audioCtx = new (window.AudioContext || (window as any).webkitAudioContext)({ sampleRate: 24000 });
      audioCtxRef.current = audioCtx;
      nextPlayTimeRef.current = audioCtx.currentTime;
      activeNodesRef.current = [];

      // Set output device if supported
      if ('setSinkId' in audioCtx && selectedSpeaker) {
        try {
          await (audioCtx as any).setSinkId(selectedSpeaker);
        } catch (e) {
          console.warn("setSinkId not supported or failed", e);
        }
      }

      // Initialize Microphone capture
      const stream = await navigator.mediaDevices.getUserMedia({
        audio: {
          deviceId: selectedMic ? { exact: selectedMic } : undefined,
          channelCount: 1,
          sampleRate: 16000,
          echoCancellation: true,
          noiseSuppression: true,
        }
      });
      streamRef.current = stream;

      const source = audioCtx.createMediaStreamSource(stream);
      const processor = audioCtx.createScriptProcessor(1024, 1, 1);
      processorRef.current = processor;

      // Connect to Gemini Live API
      const sessionPromise = ai.live.connect({
        model: "gemini-2.5-flash-native-audio-preview-09-2025",
        config: {
          responseModalities: [Modality.AUDIO],
          systemInstruction: SYSTEM_INSTRUCTION,
          speechConfig: {
            voiceConfig: { prebuiltVoiceConfig: { voiceName: "Fenrir" } },
          },
        },
        callbacks: {
          onopen: () => {
            setStatus('active');
            setIsListening(true);
            
            // Start processing audio
            processor.onaudioprocess = (e) => {
              const inputData = e.inputBuffer.getChannelData(0);
              
              // Simple volume check for visual feedback
              let sum = 0;
              for (let i = 0; i < inputData.length; i++) {
                sum += Math.abs(inputData[i]);
              }
              const average = sum / inputData.length;
              setIsUserSpeaking(average > 0.01);

              const pcm16 = floatTo16BitPCM(inputData);
              const base64Data = arrayBufferToBase64(pcm16.buffer);
              
              sessionPromise.then((session) => {
                session.sendRealtimeInput({
                  media: { data: base64Data, mimeType: 'audio/pcm;rate=16000' }
                });
              });
            };
            
            source.connect(processor);
            processor.connect(audioCtx.destination);
          },
          onmessage: async (message: LiveServerMessage) => {
            // Handle Audio Output
            const base64Audio = message.serverContent?.modelTurn?.parts[0]?.inlineData?.data;
            if (base64Audio && audioCtxRef.current) {
              setIsBotSpeaking(true);
              if (botSpeakingTimeoutRef.current) clearTimeout(botSpeakingTimeoutRef.current);
              botSpeakingTimeoutRef.current = setTimeout(() => setIsBotSpeaking(false), 500);

              const pcmData = base64ToArrayBuffer(base64Audio);
              const int16Data = new Int16Array(pcmData);
              const float32Data = int16ToFloat32(int16Data);
              
              const audioBuffer = audioCtxRef.current.createBuffer(1, float32Data.length, 24000);
              audioBuffer.getChannelData(0).set(float32Data);
              
              const bufferSource = audioCtxRef.current.createBufferSource();
              bufferSource.buffer = audioBuffer;
              bufferSource.connect(audioCtxRef.current.destination);
              
              // Keep track of active nodes so we can stop them if interrupted
              bufferSource.onended = () => {
                activeNodesRef.current = activeNodesRef.current.filter(n => n !== bufferSource);
              };
              activeNodesRef.current.push(bufferSource);
              
              if (nextPlayTimeRef.current < audioCtxRef.current.currentTime) {
                nextPlayTimeRef.current = audioCtxRef.current.currentTime;
              }
              
              bufferSource.start(nextPlayTimeRef.current);
              nextPlayTimeRef.current += audioBuffer.duration;
            }

            // Handle Interruption (when user speaks over the bot)
            if (message.serverContent?.interrupted) {
              // Stop all currently playing audio chunks
              activeNodesRef.current.forEach(node => {
                try { node.stop(); } catch (e) {}
              });
              activeNodesRef.current = [];
              
              nextPlayTimeRef.current = audioCtxRef.current?.currentTime || 0;
              setIsBotSpeaking(false);
            }
          },
          onerror: (error) => {
            console.error("Live API Error:", error);
            setErrorMessage("Връзката с AI беше прекъсната. Моля, опитайте отново.");
            stopSession();
          },
          onclose: () => {
            stopSession();
          }
        }
      });

      sessionRef.current = sessionPromise;

    } catch (error: any) {
      console.error("Error starting session:", error);
      setErrorMessage(error.message || "Неуспешно свързване с микрофона или AI.");
      stopSession();
    }
  };

  const stopSession = () => {
    setIsListening(false);
    setStatus('idle');
    setIsBotSpeaking(false);
    setIsUserSpeaking(false);
    
    if (botSpeakingTimeoutRef.current) {
      clearTimeout(botSpeakingTimeoutRef.current);
    }
    
    // Stop all active audio nodes
    activeNodesRef.current.forEach(node => {
      try { node.stop(); } catch (e) {}
    });
    activeNodesRef.current = [];

    if (processorRef.current) {
      processorRef.current.disconnect();
      processorRef.current = null;
    }
    if (streamRef.current) {
      streamRef.current.getTracks().forEach(track => track.stop());
      streamRef.current = null;
    }
    if (audioCtxRef.current) {
      audioCtxRef.current.close();
      audioCtxRef.current = null;
    }
    if (sessionRef.current) {
      sessionRef.current.then((session: any) => session.close()).catch(console.error);
      sessionRef.current = null;
    }
  };

  const toggleBot = () => {
    if (isListening) {
      stopSession();
    } else {
      startSession();
    }
  };

  return (
    <div className="min-h-screen bg-slate-50 text-slate-900 font-sans">
      <header className="bg-white border-b border-slate-200 px-6 py-4 flex items-center justify-between">
        <div className="flex items-center gap-2">
          <div className="bg-emerald-500 p-2 rounded-lg">
            <Headphones className="w-5 h-5 text-white" />
          </div>
          <h1 className="text-xl font-semibold tracking-tight">Jointerra AI Assistant (Browser Mode)</h1>
        </div>
        <div className="flex items-center gap-2 text-sm text-slate-500">
          <span className="flex items-center gap-1">
            <span className={`w-2 h-2 rounded-full ${isListening ? 'bg-emerald-500 animate-pulse' : 'bg-slate-300'}`}></span>
            {isListening ? 'Ботът слуша и говори' : 'Ботът е в готовност'}
          </span>
        </div>
      </header>

      <main className="max-w-5xl mx-auto p-6 grid grid-cols-1 lg:grid-cols-12 gap-8 mt-8">
        <div className="lg:col-span-7 space-y-6">
          <div className="bg-white rounded-2xl shadow-sm border border-slate-200 p-8 text-center">
            <div className={`w-24 h-24 mx-auto rounded-full flex items-center justify-center mb-6 transition-all duration-300 ${isBotSpeaking ? 'bg-emerald-100 scale-110 shadow-lg shadow-emerald-100' : 'bg-slate-100'}`}>
              {status === 'connecting' ? (
                <Loader2 className="w-12 h-12 text-emerald-500 animate-spin" />
              ) : isListening ? (
                <Mic className={`w-12 h-12 ${isBotSpeaking ? 'text-emerald-600' : 'text-emerald-400'}`} />
              ) : (
                <MicOff className="w-12 h-12 text-slate-400" />
              )}
            </div>
            
            <h2 className="text-2xl font-semibold mb-2">
              {status === 'connecting' ? 'Свързване...' : isListening ? 'AI Ботът е активен' : 'AI Ботът е изключен'}
            </h2>
            <p className="text-slate-500 mb-8 max-w-md mx-auto">
              Тъй като телефонните номера са скрити във вашия CRM, ботът се свързва директно с аудиото на вашия браузър.
            </p>

            {errorMessage && (
              <div className="mb-6 p-4 bg-red-50 text-red-700 rounded-xl text-sm border border-red-100 text-left">
                {errorMessage}
              </div>
            )}

            <button
              onClick={toggleBot}
              disabled={status === 'connecting'}
              className={`w-full py-4 px-4 rounded-xl font-medium transition-colors flex items-center justify-center gap-2 text-lg disabled:opacity-50 disabled:cursor-not-allowed ${
                isListening 
                  ? 'bg-red-100 text-red-600 hover:bg-red-200' 
                  : 'bg-emerald-600 text-white hover:bg-emerald-700'
              }`}
            >
              {status === 'connecting' ? (
                <>
                  <Loader2 className="w-6 h-6 animate-spin" />
                  Свързване с AI...
                </>
              ) : isListening ? (
                <>
                  <MicOff className="w-6 h-6" />
                  Спри AI Бота
                </>
              ) : (
                <>
                  <PhoneCall className="w-6 h-6" />
                  Активирай AI Бота за следващия разговор
                </>
              )}
            </button>

            {isListening && (
              <div className="mt-8 grid grid-cols-2 gap-4 text-left">
                <div className={`p-4 rounded-xl border transition-colors ${isUserSpeaking ? 'bg-indigo-50 border-indigo-200' : 'bg-slate-50 border-slate-100'}`}>
                  <div className="flex items-center gap-2 mb-2">
                    <Activity className={`w-4 h-4 ${isUserSpeaking ? 'text-indigo-500 animate-pulse' : 'text-slate-400'}`} />
                    <span className="font-medium text-slate-700 text-sm">Вие (Микрофон)</span>
                  </div>
                  <p className="text-xs text-slate-500">
                    {isUserSpeaking ? 'Засича се звук...' : 'Тишина'}
                  </p>
                </div>
                
                <div className={`p-4 rounded-xl border transition-colors ${isBotSpeaking ? 'bg-emerald-50 border-emerald-200' : 'bg-slate-50 border-slate-100'}`}>
                  <div className="flex items-center gap-2 mb-2">
                    <Activity className={`w-4 h-4 ${isBotSpeaking ? 'text-emerald-500 animate-pulse' : 'text-slate-400'}`} />
                    <span className="font-medium text-slate-700 text-sm">AI Бот (Слушалки)</span>
                  </div>
                  <p className="text-xs text-slate-500">
                    {isBotSpeaking ? 'Ботът говори в момента...' : 'Изчаква...'}
                  </p>
                </div>
              </div>
            )}
          </div>
        </div>

        <div className="lg:col-span-5 space-y-6">
          <div className="bg-white rounded-2xl shadow-sm border border-slate-200 p-6">
            <div className="flex items-center gap-2 mb-4">
              <Settings className="w-5 h-5 text-slate-600" />
              <h2 className="text-lg font-medium">Аудио Настройки на Бота</h2>
            </div>
            
            <div className="space-y-4">
              <div>
                <label className="block text-sm font-medium text-slate-700 mb-1">
                  Микрофон (Откъде ботът слуша)
                </label>
                <select 
                  value={selectedMic} 
                  onChange={(e) => setSelectedMic(e.target.value)}
                  disabled={isListening}
                  className="w-full p-2.5 rounded-lg border border-slate-200 bg-slate-50 text-sm focus:ring-2 focus:ring-emerald-500 outline-none disabled:opacity-50"
                >
                  {mics.map(mic => (
                    <option key={mic.deviceId} value={mic.deviceId}>
                      {mic.label || `Микрофон ${mic.deviceId.slice(0, 5)}...`}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label className="block text-sm font-medium text-slate-700 mb-1">
                  Слушалки/Колонки (Откъде ботът говори)
                </label>
                <select 
                  value={selectedSpeaker} 
                  onChange={(e) => setSelectedSpeaker(e.target.value)}
                  disabled={isListening}
                  className="w-full p-2.5 rounded-lg border border-slate-200 bg-slate-50 text-sm focus:ring-2 focus:ring-emerald-500 outline-none disabled:opacity-50"
                >
                  {speakers.map(speaker => (
                    <option key={speaker.deviceId} value={speaker.deviceId}>
                      {speaker.label || `Слушалки ${speaker.deviceId.slice(0, 5)}...`}
                    </option>
                  ))}
                </select>
              </div>
            </div>
          </div>

          <div className="bg-indigo-50 rounded-2xl border border-indigo-100 p-6">
            <div className="flex items-center gap-2 mb-4">
              <Info className="w-5 h-5 text-indigo-600" />
              <h2 className="text-lg font-medium text-indigo-900">Как да свържа със CRM-а?</h2>
            </div>
            <p className="text-sm text-indigo-800 mb-4 font-medium">
              Щом нямате право да пипате настройките на CRM-а, ето 2 начина да го направите:
            </p>
            
            <div className="space-y-4">
              <div className="bg-white p-4 rounded-xl border border-indigo-100 shadow-sm">
                <h3 className="font-semibold text-indigo-900 mb-2">Начин 1: На Високоговорител (Най-лесно)</h3>
                <p className="text-xs text-slate-600 mb-2">Не изисква никакви инсталации. Използвате лаптопа/компютъра без слушалки.</p>
                <ol className="list-decimal list-inside text-xs text-slate-700 space-y-1">
                  <li>Махнете слушалките. Усилете звука на колонките.</li>
                  <li>Натиснете <strong>"Активирай AI Бота"</strong> тук.</li>
                  <li>Отидете в CRM-а и натиснете слушалката.</li>
                  <li>Гласът на клиента излиза от колонките и влиза в микрофона (ботът го чува).</li>
                  <li>Ботът отговаря през колонките, микрофонът го чува и го предава на клиента в CRM-а.</li>
                </ol>
              </div>

              <div className="bg-white p-4 rounded-xl border border-indigo-100 shadow-sm">
                <h3 className="font-semibold text-indigo-900 mb-2">Начин 2: С виртуален кабел (Без ехо)</h3>
                <p className="text-xs text-slate-600 mb-2">Ако искате да сте със слушалки и качеството да е перфектно.</p>
                <ol className="list-decimal list-inside text-xs text-slate-700 space-y-1">
                  <li>Инсталирайте безплатната програма <strong>VB-Cable</strong>.</li>
                  <li>Променете настройките за звук на <strong>самия Windows</strong> (долу вдясно до часовника, не в CRM-а!). Направете CABLE Input да е по подразбиране за колонки, а CABLE Output за микрофон. CRM-ът автоматично ще ги вземе.</li>
                  <li>Тук в това приложение изберете вашите <strong>реални</strong> слушалки и микрофон от падащите менюта горе.</li>
                </ol>
              </div>
            </div>
          </div>
        </div>
      </main>
    </div>
  );
}
