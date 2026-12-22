/** Zegar dla biegu online w karcie w tle: przeglądarka nie dławi timerów w workerze tak jak w oknie. */
setInterval(() => postMessage(0), 30);
