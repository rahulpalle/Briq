// Only the shipped WASM host runs in Node. Guest source is always data.
const {parentPort,workerData}=require('node:worker_threads');
global.self={postMessage:report=>parentPort.postMessage(report)};
require('../../vendor/scout/worker.js');
self.onmessage({data:workerData});
