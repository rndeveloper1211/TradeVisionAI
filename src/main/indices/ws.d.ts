declare module "ws" {
  export default class WebSocket {
    constructor(
      url: string,
      options: {
        headers: { Authorization: string };
        handshakeTimeout: number;
        maxPayload: number;
      },
    );
    readyState: number;
    on(event: "error" | "close" | "open", callback: () => void): void;
    on(event: "message", callback: (data: Buffer) => void): void;
    send(data: string): void;
    terminate(): void;
  }
}
