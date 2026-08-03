# Промпт для глубокого исследования и создания MVP плагина Qobuz для Movian

## Цель
Создать минимально жизнеспособный плагин (MVP) для стримингового сервиса Qobuz в медиацентре Movian (ранее Showtime). Плагин должен позволять авторизоваться, искать музыку, просматривать альбомы/исполнителей и воспроизводить треки.

## Контекст
- **Movian** — медиацентр на Duktape (ECMAScript), работает на PS3, Raspberry Pi, Android, Linux и др.
- **Qobuz** — французский Hi-Res музыкальный стриминговый сервис с неофициальным REST API v0.2.
- Официальный API Qobuz закрыт для индивидуальных разработчиков; `app_id` и `app_secret` нужно извлекать из веб-плеера.

## Архитектура плагина (MVP)

### 1. Структура файлов
```
qobuz/
├── plugin.json          # Манифест
├── qobuz.js             # Главный скрипт
├── lib/
│   ├── api.js           # Обертка над Qobuz API
│   ├── crypto.js        # MD5-подпись запросов
│   └── utils.js         # Вспомогательные функции
```

### 2. Технический стек Movian
- **Движок**: Duktape (ECMAScript 5.1+)
- **API**: v1 (legacy) — `plugin.addURI`, `page.appendItem`, `showtime.http`
- **Модули**: `require('showtime/http')`, `require('showtime/store')`, `require('showtime/prop')`
- **Хранение**: `plugin.createStore()` для persistent storage (app_id, app_secret, auth_token)
- **UI**: Page-based навигация через URI-роуты

### 3. Требования к функционалу MVP

#### Обязательно:
- [ ] **Авторизация приложения**: Извлечение `app_id` + `app_secret` из веб-плеера Qobuz (JS-файлов типа `player-*.js`) или хранение в настройках.
- [ ] **Авторизация пользователя**: Логин по email + MD5(password) через endpoint `/user/login` или ввод готового `user_auth_token`.
- [ ] **Поиск**: Поиск по трекам, альбомам, исполнителям через `/catalog/search`.
- [ ] **Каталог**: Просмотр альбома (`/album/get`) со списком треков.
- [ ] **Воспроизведение**: Генерация стримингового URL через `/track/getFileUrl` и отдача в `page.appendItem(uri, "audio", metadata)`.
- [ ] **Настройки**: Глобальные настройки для ввода credentials и выбора качества (MP3-320, FLAC, FLAC-HiRes-96, FLAC-HiRes-192).

#### Желательно:
- [ ] Кэширование результатов API (`plugin.cachePut`/`cacheGet`).
- [ ] Плейлисты / Избранное (через `/playlist/getUserPlaylists`).
- [ ] Обложки альбомов (`album.image.large` и т.д.).
- [ ] Обработка ошибок (429, 401, network).

### 4. Ключевые технические задачи для исследования

#### 4.1. Извлечение app_id и app_secret из веб-плеера
- URL веб-плеера: `https://play.qobuz.com`
- Исследовать JS-бандлы (Chrome DevTools → Sources → `player-*.js` или `app-*.js`).
- Найти переменные/константы с `app_id` и `app_secret`.
- Проверить, не меняются ли они при обновлении фронтенда.
- **Альтернатива**: Использовать известные публичные пары из open-source проектов (QobuzApiSharp, qobuz-dl).

#### 4.2. Алгоритм подписи запросов
Qobuz требует MD5-подпись для защищенных endpoint'ов:
```
signature = MD5(request_params_sorted_alphabetically + app_secret + timestamp)
```
Исследовать точный формат:
- Как сортируются параметры (ключ=значение, разделитель)?
- Какой timestamp используется (Unix epoch в секундах)?
- Где именно добавляется timestamp (в query string или в подпись)?

Референс: [QobuzApiSharp](https://github.com/DJDoubleD/QobuzApiSharp), [qobuz-api (Rust)](https://github.com/loxoron218/qobuz-api).

#### 4.3. Аутентификация пользователя
- Endpoint: `POST /api.json/0.2/user/login`
- Параметры: `email`, `password` (MD5), `app_id`.
- Ответ: `user_auth_token`, `credential.id`.
- Исследовать: нужна ли подпись для `/user/login` или только `app_id`?
- Исследовать срок жизни токена и механизм refresh.

#### 4.4. Стриминг
- Endpoint: `/track/getFileUrl`
- Параметры: `track_id`, `format_id` (5=MP3-320, 6=FLAC, 7=FLAC-HiRes-96, 27=FLAC-HiRes-192), `intent`.
- Ответ: прямой URL на файл без DRM.
- Исследовать: нужен ли `user_auth_token` в подписи или в headers?

#### 4.5. Movian API — аудио воспроизведение
- Использовать `page.appendItem(streamUrl, "audio", { title: ..., albumart: ... })`.
- Проверить поддержку FLAC/Hi-Res на разных платформах (PS3 может не тянуть 24/192).
- Исследовать gapless playback в Movian.

#### 4.6. Обработка пагинации
- Qobuz API возвращает `limit`/`offset`.
- Реализовать `page.appendItem("nextpage", ...)` или `page.paginator`.

### 5. Референсные репозитории (обязательно изучить)
1. **QobuzApiSharp** (C#) — полная реализация API, подпись, форматы.  
   https://github.com/DJDoubleD/QobuzApiSharp
2. **qobuz-api (Rust)** — альтернативная реализация с поддержкой скачивания.  
   https://github.com/loxoron218/qobuz-api
3. **plugin.audio.qobuz (Kodi)** — плагин для Kodi, ближайший аналог по архитектуре.  
   https://github.com/tidalf/plugin.audio.qobuz
4. **qobuz-dl (Python)** — CLI-скачивальщик, простая реализация API.  
   https://github.com/vitiko98/qobuz-dl
5. **Movian PCRadio Plugin** — пример аудиоплагина для Movian.  
   https://github.com/Buksa/movian-plugin-pcradio
6. **Movian Plugin Development Guide** — официальная документация.  
   https://breezetemple.github.io/2018/01/10/movian-plugin-development/

### 6. Ожидаемый результат
- Работающий `plugin.json` + `qobuz.js` с базовым функционалом.
- README с инструкцией по установке и настройке.
- Список известных ограничений (регион, форматы, стабильность app_id).

### 7. Ограничения и риски
- **Легальность**: Неофициальный статус API; Qobuz может заблокировать ключи.
- **Стабильность**: `app_id`/`app_secret` могут устареть при обновлении веб-плеера.
- **Регион**: API привязано к стране аккаунта; нужно учитывать `country_code`.
- **Производительность**: Hi-Res FLAC может не работать на слабом железе (PS3).

---

**Задача**: Провести полное исследование по всем пунктам, реализовать MVP и предоставить готовый код с комментариями.
