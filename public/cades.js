// CryptoPro Browser plug-in (asynchronous API only). No key export or PIN handling.
export class SigningError extends Error {}

export async function connect() {
  const hint = 'КриптоПро недоступен. Установите КриптоПро CSP и плагин, включите расширение браузера и обновите страницу.';
  if (!window.isSecureContext || !window.crypto?.subtle)
    throw new SigningError('Откройте страницу по HTTPS в современном браузере.');
  if (!window.cadesplugin) {
    window.cadesplugin_skip_extension_install = true;
    window.cadesplugin_load_timeout = 12000;
    await new Promise((resolve, reject) => {
      const script = document.createElement('script');
      script.src = '/vendor/cadesplugin_api.js?v=2.4.5';
      script.integrity = 'sha384-5w5a3gj2rEglmho8SnY3toHnjMQcHhMaXB5mtbfOLeQlxELCBi7zLlvwgG5pvUwT';
      script.onload = resolve;
      script.onerror = () => reject(new SigningError('Не загрузился модуль КриптоПро. Обновите страницу.'));
      document.head.append(script);
    });
  }
  const api = window.cadesplugin;
  try { await api; } catch { throw new SigningError(hint); }
  if (typeof api?.CreateObjectAsync !== 'function') throw new SigningError(hint);
  // cadesplugin is itself a Promise. Do not return it directly from an async function.
  return {api};
}

export function asBase64(bytes) {
  // Multiples of 3 avoid padding inside the result. Do not spread an entire file onto the stack.
  let value = '';
  for (let i = 0; i < bytes.length; i += 24576)
    value += btoa(String.fromCharCode(...bytes.subarray(i, i + 24576)));
  return value;
}

function decode64(text) {
  const raw = atob(text);
  const bytes = new Uint8Array(raw.length);
  for (let i = 0; i < raw.length; i++) bytes[i] = raw.charCodeAt(i);
  return bytes;
}

export function signatureBytes(input) {
  try {
    if (input instanceof Uint8Array && input[0] === 0x30) return input;
    const text = typeof input === 'string' ? input : new TextDecoder('utf-8', {fatal:true}).decode(input);
    const bytes = decode64(text.trim().replace(/^-----BEGIN (CMS|PKCS7)-----([\s\S]*)-----END \1-----$/, '$2'));
    if (bytes[0] === 0x30) return bytes;
  } catch {}
  throw new SigningError('Не удалось прочитать подпись. Выберите отдельный файл .sig или .p7s в формате CAdES-BES.');
}

export async function sha256(bytes) {
  const hash = new Uint8Array(await crypto.subtle.digest('SHA-256', bytes));
  return Array.from(hash, b => b.toString(16).padStart(2, '0')).join('');
}

// SHA-256 of DER, checked against the public e-trust.gosuslugi.ru downloads (see README).
// A pin restricts a successful CryptoPro chain validation. It cannot grant local trust.
const roots = new Map([
  ['4bb37cc7c0ff4bf2aa893e95076ebb3565c69237ee1b61635beee4c1966495c7', 'ГУЦ 2022'],
  ['a2375989f1e52984eb138416012e1d302b44c2026290d45890640c739dd32aa8', 'ГУЦ 2026'],
]);
const gost = new Map([['1.2.643.7.1.1.1.1', 256], ['1.2.643.7.1.1.1.2', 512]]);
const fingerprint = async cert => sha256(decode64(await cert.Export(0))); // public X.509 certificate
const profileError = 'Нужен квалифицированный сертификат ГОСТ 2012 для подписи документов.';

async function checkChain(cert) {
  const status = await cert.IsValid();
  if (!await status.Result)
    throw new SigningError('КриптоПро не подтвердил сертификат. Проверьте цепочку доверия и доступность списков отзыва.');
  const chain = await status.ValidationCertificates;
  const count = await chain.Count;
  // Some plug-in versions enumerate from the root, others from the leaf.
  for (const index of [1, count]) {
    if (count < 2) break;
    const name = roots.get(await fingerprint(await chain.Item(index)));
    if (name) return name;
  }
  throw new SigningError('Цепочка не ведёт к поддерживаемому корневому сертификату Минцифры 2022 или 2026 года.');
}

async function inspect(cert, signing) {
  const key = await cert.PublicKey();
  const bits = gost.get(await (await key.Algorithm).Value);
  if (!bits) throw new SigningError(profileError);
  const usage = await cert.KeyUsage();
  if (!await usage.IsPresent || !await usage.IsNonRepudiationEnabled || await usage.IsKeyCertSignEnabled ||
      await (await cert.BasicConstraints()).IsCertificateAuthority) throw new SigningError(profileError);
  const now = Date.now(), from = new Date(await cert.ValidFromDate), until = new Date(await cert.ValidToDate);
  if (!(from <= now && now <= until)) throw new SigningError('Срок действия сертификата истёк или ещё не начался.');
  const extensions = await cert.Extensions(), oids = new Set();
  const count = await extensions.Count;
  for (let i = 1; i <= count; i++) {
    const ext = await extensions.Item(i);
    oids.add(await (await ext.OID).Value);
  }
  // subjectSignTool, issuerSignTool and certificatePolicies are profile indicators, not proof of accreditation.
  if (!['1.2.643.100.111', '1.2.643.100.112', '2.5.29.32'].every(oid => oids.has(oid)))
    throw new SigningError(profileError);
  if (oids.has('2.5.29.16')) {
    const start = await cert.PrivateKeyUsagePeriodFrom, end = await cert.PrivateKeyUsagePeriodTo;
    if (end == null || !(new Date(end) >= now) || (start != null && !(new Date(start) <= now)))
      throw new SigningError('Не удалось подтвердить срок действия ключа подписи на текущую дату.');
  }
  if (signing && !await cert.HasPrivateKey()) throw new SigningError('Для этого сертификата нет доступа к закрытому ключу.');
  const root = await checkChain(cert);
  return {
    id:await fingerprint(cert), root, bits, until,
    name:await cert.GetInfo(0) || await cert.SubjectName,
    issuer:await cert.GetInfo(1) || await cert.IssuerName, serial:await cert.SerialNumber,
  };
}

async function withStore(api, source, work) {
  const store = await api.CreateObjectAsync('CAdESCOM.Store');
  if (source === 'token') await store.Open(api.CADESCOM_CONTAINER_STORE);
  else await store.Open(api.CAPICOM_CURRENT_USER_STORE, api.CAPICOM_MY_STORE, api.CAPICOM_STORE_OPEN_MAXIMUM_ALLOWED);
  try { return await work(await store.Certificates); }
  finally { await store.Close(); }
}

export async function certificates(api) {
  const found = new Map(), issues = new Set();
  for (const source of ['personal', 'token']) {
    try {
      await withStore(api, source, async items => {
        const count = await items.Count;
        for (let i = 1; i <= count; i++) {
          try {
            const cert = await items.Item(i);
            if (!await cert.HasPrivateKey() || found.has(await fingerprint(cert))) continue;
            const info = await inspect(cert, true);
            found.set(info.id, {...info, source});
          } catch (e) {
            if (cancelled(e)) throw e;
            issues.add(e instanceof SigningError ? e.message : 'Не удалось прочитать сертификат. Проверьте версию КриптоПро и доступ к ключу.');
          }
        }
      });
    } catch (e) {
      if (cancelled(e)) throw e;
      issues.add('Не удалось открыть ' + (source === 'token' ? 'носитель ключа.' : 'личное хранилище сертификатов.'));
    }
  }
  return {items:[...found.values()], issues:[...issues]};
}

async function signedData(api, base64) {
  if (!base64) throw new SigningError('Выберите непустой документ.');
  const value = await api.CreateObjectAsync('CAdESCOM.CadesSignedData');
  await value.propset_ContentEncoding(api.CADESCOM_BASE64_TO_BINARY);
  await value.propset_Content(base64);
  return value;
}

export async function verify(api, content, signature) {
  const data = await signedData(api, content);
  const result = await data.VerifyCades(asBase64(signature), api.CADESCOM_CADES_BES, true);
  const signers = await data.Signers, count = await signers.Count;
  const invalid = 'КриптоПро не подтвердил подпись документа.';
  if (result === false || !Number.isInteger(count) || count < 1) throw new SigningError(invalid);
  const people = [];
  for (let i = 1; i <= count; i++) {
    const signer = await signers.Item(i);
    if (!await (await signer.SignatureStatus).IsValid) throw new SigningError(invalid);
    people.push(await inspect(await signer.Certificate, false));
  }
  return people;
}

export async function sign(api, content, selected) {
  // Reopen the store and bind the operation to the exact certificate reviewed by the user.
  const signature = await withStore(api, selected.source, async items => {
    const count = await items.Count;
    for (let i = 1; i <= count; i++) {
      const cert = await items.Item(i);
      if (!await cert.HasPrivateKey() || await fingerprint(cert) !== selected.id) continue;
      await inspect(cert, true);
      const signer = await api.CreateObjectAsync('CAdESCOM.CPSigner');
      await signer.propset_Certificate(cert);
      await signer.propset_CheckCertificate(true);
      await signer.propset_Options(api.CAPICOM_CERTIFICATE_INCLUDE_CHAIN_EXCEPT_ROOT);
      const data = await signedData(api, content);
      return signatureBytes(await data.SignCades(signer, api.CADESCOM_CADES_BES, true));
    }
    throw new SigningError('Сертификат больше не доступен. Подключите носитель и повторите поиск.');
  });
  const people = await verify(api, content, signature);
  if (people.length !== 1 || people[0].id !== selected.id)
    throw new SigningError('Сертификат в подписи не совпал с выбранным. Повторите поиск.');
  return {signature, people};
}

function cancelled(error) {
  return /0x(?:80090036|800704c7|8010006e)|отмен|cancelled/i.test(String(error?.message || error));
}

export function explain(error, mode) {
  if (error instanceof SigningError) return error.message;
  if (cancelled(error)) return 'Операция отменена. Данные не отправлялись.';
  const code = String(error?.message || error).match(/0x[\da-f]{8}/i)?.[0];
  const hint = mode === 'verify'
    ? 'Проверка не пройдена. Убедитесь, что выбрали исходный документ и его отдельную подпись CAdES-BES. Проверьте доверие к сертификату.'
    : 'КриптоПро не завершил операцию. Проверьте носитель, сертификаты и версию плагина.';
  return code ? hint + ' Код КриптоПро ' + code + '.' : hint;
}
