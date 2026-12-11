let socketScript;

export function loadSocketClient() {
  socketScript ||= new Promise((resolve, reject) => {
    const script = document.createElement('script');
    script.src = '/socket.io/socket.io.js';
    script.onload = () => resolve(window.io);
    script.onerror = () => { socketScript = null; script.remove(); reject(new Error('Socket indisponible')); };
    document.head.append(script);
  });
  return socketScript;
}
