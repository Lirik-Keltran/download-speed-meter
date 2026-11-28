"use strict";

const { performance } = require("node:perf_hooks");

const REQUEST_COUNT = 10;
const TIMEOUT_MS = 30_000;
const BYTES_PER_MB = 1_000_000;
const BITS_PER_MEGABIT = 1_000_000;
const USAGE = "Запуск: node speed.js <url>";
const INVALID_URL = "Укажите корректный URL с протоколом HTTP или HTTPS.";
const err = (error) => ({ ok: false, error });

const parseUrl = ([address, ...extra]) => {
  if (!address) {
    return err("Укажите URL.\n" + USAGE);
  }
  if (extra.length > 0) {
    return err("Укажите только URL.\n" + USAGE);
  }
  const url = address.trim();
  if (!/^https?:/i.test(url) || (typeof URL.canParse === "function" && !URL.canParse(url))) {
    return err(INVALID_URL);
  }
  return { ok: true, value: url };
};

const download = async (url) => {
  const signal = AbortSignal.timeout(TIMEOUT_MS);
  const start = performance.now();
  let readingBody = false;
  try {
    const response = await fetch(url, { method: "GET", signal, redirect: "manual" });
    readingBody = true;
    let bytes = 0;
    for await (const chunk of response.body ?? []) {
      bytes += chunk.byteLength;
    }
    if (!response.ok) {
      return err("HTTP " + response.status);
    }
    return { ok: true, value: { bytes, ms: performance.now() - start } };
  } catch (error) {
    if (signal.aborted) {
      return err("истёк таймаут (" + TIMEOUT_MS + " мс)");
    }
    // В ранних версиях Node.js 18 URL проверяет сам fetch.
    if (error.cause?.code === "ERR_INVALID_URL") {
      return err(INVALID_URL);
    }
    return err(readingBody ? "ошибка чтения тела ответа" : "ошибка сети");
  }
};

const runRequests = async (url) => {
  const results = [];
  for (let number = 1; number <= REQUEST_COUNT; number += 1) {
    const result = await download(url);
    if (!result.ok) {
      return err("запрос " + number + "/" + REQUEST_COUNT + ": " + result.error);
    }
    results.push(result.value);
  }
  return { ok: true, value: results };
};

const printReport = (results) => {
  const total = results.reduce(
    (sum, { bytes, ms }) => ({ bytes: sum.bytes + bytes, ms: sum.ms + ms }),
    { bytes: 0, ms: 0 },
  );
  const bytesPerSecond = total.ms > 0 ? total.bytes * 1000 / total.ms : 0;
  const mbPerSecond = bytesPerSecond / BYTES_PER_MB;
  const megabitsPerSecond = bytesPerSecond * 8 / BITS_PER_MEGABIT;

  results.forEach(({ bytes, ms }, index) => {
    console.log("Запрос " + (index + 1) + "/" + REQUEST_COUNT + ": " + ms.toFixed(2) +
      " мс, " + (bytes / BYTES_PER_MB).toFixed(6) + " МБ");
  });
  console.log("Среднее время: " + (total.ms / REQUEST_COUNT).toFixed(2) + " мс");
  console.log("Суммарный объём: " + (total.bytes / BYTES_PER_MB).toFixed(6) + " МБ");
  console.log("Средняя скорость: " + mbPerSecond.toFixed(4) + " МБ/с (" + megabitsPerSecond.toFixed(4) + " Мбит/с)");
};

const main = async (args) => {
  const url = parseUrl(args);
  const result = url.ok ? await runRequests(url.value) : url;
  if (!result.ok) {
    console.error("Ошибка: " + result.error);
    process.exitCode = 1;
    return;
  }
  printReport(result.value);
};

main(process.argv.slice(2));
