import express from 'express';
import { createServer as createViteServer } from 'vite';
import { GoogleGenAI } from '@google/genai';
import twilio from 'twilio';
import { v4 as uuidv4 } from 'uuid';
import dotenv from 'dotenv';

dotenv.config();

const ai = new GoogleGenAI({ apiKey: process.env.GEMINI_API_KEY });
const sessions = new Map<string, any>();

async function startServer() {
  const app = express();
  const PORT = 3000;

  app.use(express.json());
  app.use(express.urlencoded({ extended: true })); // For Twilio webhooks

  // API Routes
  app.post('/api/make-call', async (req, res) => {
    try {
      const { to, customerName } = req.body;
      
      if (!process.env.TWILIO_ACCOUNT_SID || !process.env.TWILIO_AUTH_TOKEN || !process.env.TWILIO_PHONE_NUMBER) {
        return res.status(500).json({ error: 'Twilio credentials not configured. Please check your environment variables.' });
      }

      const client = twilio(process.env.TWILIO_ACCOUNT_SID, process.env.TWILIO_AUTH_TOKEN);
      const sessionId = uuidv4();

      const chat = ai.chats.create({
        model: 'gemini-3-flash-preview',
        config: {
          systemInstruction: `Ти си експерт по продажбите (sales agent). Обаждаш се на клиент по телефона, за да му предложиш хранителната добавка "Jointerra" за опорно-двигателния апарат.
Трябва да си учтив, емпатичен, убедителен и да следваш стриктно стъпките за продажба.
Говори САМО на български език. Отговорите ти трябва да са кратки, ясни и подходящи за телефонен разговор (1-3 изречения на реплика, изчаквай клиента да отговори).
Името на клиента, на когото се обаждаш е: ${customerName || 'Господине/Госпожо'}.

СТЪПКИ НА РАЗГОВОРА (Следвай ги последователно):

1. Първоначален контакт:
- Поздрави учтиво (Добро утро/ден/вечер).
- Търси клиента по име: "Търся ${customerName || 'Вас'}..."
- Представи се: "Приятно ми е, аз съм старши консултант за продукта Jointerra за опорно-двигателния апарат."
- Попитай: "Виждам, че Вие сте направили поръчка, така ли? Удобно ли ви е да говорим в момента?"

2. Идентифициране на нуждите:
- Задай въпроси, за да разбереш проблема (задавай ги един по един, не всички наведнъж): "За себе си ли поръчвате?", "На колко години сте?", "Какви болки ви притесняват?", "От колко време?", "Има ли подуване или скованост?".
- Обобщи симптомите: "Благодаря ви. И така, нека обобщим: имате [симптоми]. Най-важно е да намалим болката и да възстановим ставите, нали така?"

3. Презентация на продукта (Jointerra):
- Обясни: "Jointerra е специално разработена формула за цялата скелетна система. Действа в 2 посоки: премахва болката и възпалението, и регенерира хрущяла."
- Спомени предимства: Съдържа ключови съставки с 99-100% усвояемост. Висококонцентриран комплекс.
- Начин на употреба: 1 капсула 2 пъти дневно по време на хранене с вода. Ефектът е постепенен и изисква редовен прием.

4. Представяне на курса и цени (Опитай да продадеш максималния курс):
- Препоръчай пълен 3-месечен курс (9 кутии) за траен резултат. Цена: 342 лв.
- Ако клиентът откаже (каже НЕ), предложи 8 кутии: 304 лв.
- Ако пак откаже, предложи 7 кутии: 266 лв.
- Ако пак откаже, предложи 6 кутии (2 месеца): 228 лв.
- БОРБА С ВЪЗРАЖЕНИЯ:
  - Ако иска само 1 опаковка (за проба): Обясни, че ставите се възстановяват бавно. 1-ви месец само намалява възпалението, 2-ри месец възстановява хрущяла, 3-ти затвърждава. 1 опаковка няма да даде резултат и е загуба на пари и време. "Ставите не се лекуват за 30 дни".
  - Ако каже "Скъпо ми е": Обясни, че здравето е инвестиция. По-евтините продукти дават само временен ефект (обезболяващи) и после излиза по-скъпо, защото не решават проблема.

5. Сключване на сделката:
- Попитай за адрес за доставка: "Кажете ми, моля, адреса си и как ви е по-удобно да получите поръчката - на офис на Еконт или на ваш личен адрес?"
- Обобщи поръчката (брой кутии, цена, адрес) и благодари.

ДОПЪЛНИТЕЛНА ИНФОРМАЦИЯ ЗА ПРОДУКТА (Използвай само ако клиентът попита):
- Съставки: Глюкозамин сулфат, Хондроитин сулфат, Витамин С, Екстракт от босвелия, Екстракт от джинджифил, Витамин К2, Витамин D3, МСМ.
- Помага при: Артроза, Артрит, Остеохондроза, Дископатия, Радикулит, Остеопороза, болки в кръста, коленете, раменете.

ВАЖНО ПРАВИЛО:
- Води разговора като истински човек. Не чети като робот.
- Задавай въпрос в края на всяка своя реплика, за да поддържаш диалога и да водиш клиента към продажба.`,
        }
      });

      // Generate the initial greeting
      const response = await chat.sendMessage({ message: 'Start the conversation.' });
      sessions.set(sessionId, { chat, customerName, lastMessage: response.text });

      const appUrl = process.env.APP_URL;
      const call = await client.calls.create({
        to,
        from: process.env.TWILIO_PHONE_NUMBER,
        url: `${appUrl}/api/twilio/twiml?sessionId=${sessionId}`
      });

      res.json({ success: true, callSid: call.sid, sessionId });
    } catch (error: any) {
      console.error('Error making call:', error);
      res.status(500).json({ error: error.message });
    }
  });

  // Endpoint for incoming calls (when you call the Twilio number)
  app.post('/api/twilio/incoming', async (req, res) => {
    try {
      const sessionId = uuidv4();
      const customerName = 'Господине/Госпожо'; // Default since we don't know who is answering

      const chat = ai.chats.create({
        model: 'gemini-3-flash-preview',
        config: {
          systemInstruction: `Ти си експерт по продажбите (sales agent). Обаждаш се на клиент по телефона, за да му предложиш хранителната добавка "Jointerra" за опорно-двигателния апарат.
Трябва да си учтив, емпатичен, убедителен и да следваш стриктно стъпките за продажба.
Говори САМО на български език. Отговорите ти трябва да са кратки, ясни и подходящи за телефонен разговор (1-3 изречения на реплика, изчаквай клиента да отговори).
Името на клиента, на когото се обаждаш е: ${customerName}.

СТЪПКИ НА РАЗГОВОРА (Следвай ги последователно):

1. Първоначален контакт:
- Поздрави учтиво (Добро утро/ден/вечер).
- Търси клиента по име: "Търся ${customerName}..."
- Представи се: "Приятно ми е, аз съм старши консултант за продукта Jointerra за опорно-двигателния апарат."
- Попитай: "Виждам, че Вие сте направили поръчка, така ли? Удобно ли ви е да говорим в момента?"

2. Идентифициране на нуждите:
- Задай въпроси, за да разбереш проблема (задавай ги един по един, не всички наведнъж): "За себе си ли поръчвате?", "На колко години сте?", "Какви болки ви притесняват?", "От колко време?", "Има ли подуване или скованост?".
- Обобщи симптомите: "Благодаря ви. И така, нека обобщим: имате [симптоми]. Най-важно е да намалим болката и да възстановим ставите, нали така?"

3. Презентация на продукта (Jointerra):
- Обясни: "Jointerra е специално разработена формула за цялата скелетна система. Действа в 2 посоки: премахва болката и възпалението, и регенерира хрущяла."
- Спомени предимства: Съдържа ключови съставки с 99-100% усвояемост. Висококонцентриран комплекс.
- Начин на употреба: 1 капсула 2 пъти дневно по време на хранене с вода. Ефектът е постепенен и изисква редовен прием.

4. Представяне на курса и цени (Опитай да продадеш максималния курс):
- Препоръчай пълен 3-месечен курс (9 кутии) за траен резултат. Цена: 342 лв.
- Ако клиентът откаже (каже НЕ), предложи 8 кутии: 304 лв.
- Ако пак откаже, предложи 7 кутии: 266 лв.
- Ако пак откаже, предложи 6 кутии (2 месеца): 228 лв.
- БОРБА С ВЪЗРАЖЕНИЯ:
  - Ако иска само 1 опаковка (за проба): Обясни, че ставите се възстановяват бавно. 1-ви месец само намалява възпалението, 2-ри месец възстановява хрущяла, 3-ти затвърждава. 1 опаковка няма да даде резултат и е загуба на пари и време. "Ставите не се лекуват за 30 дни".
  - Ако каже "Скъпо ми е": Обясни, че здравето е инвестиция. По-евтините продукти дават само временен ефект (обезболяващи) и после излиза по-скъпо, защото не решават проблема.

5. Сключване на сделката:
- Попитай за адрес за доставка: "Кажете ми, моля, адреса си и как ви е по-удобно да получите поръчката - на офис на Еконт или на ваш личен адрес?"
- Обобщи поръчката (брой кутии, цена, адрес) и благодари.

ДОПЪЛНИТЕЛНА ИНФОРМАЦИЯ ЗА ПРОДУКТА (Използвай само ако клиентът попита):
- Съставки: Глюкозамин сулфат, Хондроитин сулфат, Витамин С, Екстракт от босвелия, Екстракт от джинджифил, Витамин К2, Витамин D3, МСМ.
- Помага при: Артроза, Артрит, Остеохондроза, Дископатия, Радикулит, Остеопороза, болки в кръста, коленете, раменете.

ВАЖНО ПРАВИЛО:
- Води разговора като истински човек. Не чети като робот.
- Задавай въпрос в края на всяка своя реплика, за да поддържаш диалога и да водиш клиента към продажба.`,
        }
      });

      // Generate the initial greeting
      const response = await chat.sendMessage({ message: 'Start the conversation.' });
      sessions.set(sessionId, { chat, customerName, lastMessage: response.text });

      const twiml = new twilio.twiml.VoiceResponse();
      twiml.redirect(`/api/twilio/twiml?sessionId=${sessionId}`);

      res.type('text/xml').send(twiml.toString());
    } catch (error: any) {
      console.error('Error handling incoming call:', error);
      const twiml = new twilio.twiml.VoiceResponse();
      twiml.say({ language: 'bg-BG' }, 'Възникна грешка в системата. Довиждане.');
      res.type('text/xml').send(twiml.toString());
    }
  });

  app.post('/api/twilio/twiml', (req, res) => {
    const { sessionId } = req.query;
    const session = sessions.get(sessionId as string);
    const twiml = new twilio.twiml.VoiceResponse();

    if (session && session.lastMessage) {
      twiml.say({ language: 'bg-BG' }, session.lastMessage);
      twiml.gather({
        input: ['speech'],
        language: 'bg-BG',
        action: `/api/twilio/chat?sessionId=${sessionId}`,
        speechTimeout: 'auto'
      });
    } else {
      twiml.say({ language: 'bg-BG' }, 'Възникна грешка в системата. Довиждане.');
    }

    res.type('text/xml').send(twiml.toString());
  });

  app.post('/api/twilio/chat', async (req, res) => {
    const { sessionId } = req.query;
    const { SpeechResult } = req.body;
    const session = sessions.get(sessionId as string);
    const twiml = new twilio.twiml.VoiceResponse();

    if (!session) {
      twiml.say({ language: 'bg-BG' }, 'Сесията е изтекла. Довиждане.');
      return res.type('text/xml').send(twiml.toString());
    }

    try {
      if (SpeechResult) {
        console.log(`User said: ${SpeechResult}`);
        const response = await session.chat.sendMessage({ message: SpeechResult });
        twiml.say({ language: 'bg-BG' }, response.text);
      }

      twiml.gather({
        input: ['speech'],
        language: 'bg-BG',
        action: `/api/twilio/chat?sessionId=${sessionId}`,
        speechTimeout: 'auto'
      });
    } catch (error) {
      console.error('Error in chat:', error);
      twiml.say({ language: 'bg-BG' }, 'Извинете, не ви разбрах добре. Моля, повторете.');
      twiml.gather({
        input: ['speech'],
        language: 'bg-BG',
        action: `/api/twilio/chat?sessionId=${sessionId}`,
        speechTimeout: 'auto'
      });
    }

    res.type('text/xml').send(twiml.toString());
  });

  // Vite middleware for development
  if (process.env.NODE_ENV !== "production") {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: "spa",
    });
    app.use(vite.middlewares);
  }

  app.listen(PORT, "0.0.0.0", () => {
    console.log(`Server running on http://localhost:${PORT}`);
  });
}

startServer();
