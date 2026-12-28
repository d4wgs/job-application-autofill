// Waits for the queue page. Chrome slows timers in pages you are not looking at, but not in a worker.
onmessage = ({ data: { id, ms } }) => setTimeout(() => postMessage(id), ms);
