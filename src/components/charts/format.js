const HOUR = 3600 * 1000;

const pad = (n) => String(n).padStart(2, '0');
/** x axis label for a unix-seconds timestamp, depending on the range span (legacy getXScale) */
export const formatTick = (sec, spanMs) => {
  const d = new Date(Number(sec) * 1000);
  if (spanMs > 24 * HOUR)
    return `${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}`;
  return `${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}`;
};

export const formatFullTime = (sec) => {
  const d = new Date(Number(sec) * 1000);
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(
    d.getSeconds()
  )}`;
};

/** Safe accessor for `data.result` of a prometheus response */
export const resultOf = (res) => (Array.isArray(res?.data?.result) ? res.data.result : []);
