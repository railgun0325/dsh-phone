package com.dsh.phone.shizuku;

import java.io.BufferedInputStream;
import java.io.BufferedWriter;
import java.io.ByteArrayOutputStream;
import java.io.Closeable;
import java.io.DataInputStream;
import java.io.EOFException;
import java.io.File;
import java.io.FileInputStream;
import java.io.IOException;
import java.io.OutputStreamWriter;
import java.io.Writer;
import java.net.InetSocketAddress;
import java.net.ServerSocket;
import java.net.Socket;
import java.nio.ByteBuffer;
import java.nio.charset.CharacterCodingException;
import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.util.HashMap;
import java.util.Locale;
import java.util.Map;

/** Loopback only. POST /exec accepts an authenticated UTF-8 command in the
 * body, or a legacy X-DSH-Cmd header with optional binary stdin in the body. */
public final class BridgeHttp {
    public static final int PORT = 36527;
    private static final int MAX_CLIENTS = 4;
    private static final int MAX_HEADERS = 32 * 1024;
    private static final int MAX_COMMAND = 64 * 1024;
    private static final int MAX_STDIN = 1024 * 1024;

    private final File tokenFile;
    private final int port;
    private final Map<Socket, Thread> clients = new HashMap<>();
    private volatile Thread listener;
    private ServerSocket server;

    public BridgeHttp(File tokenFile) { this(tokenFile, PORT); }
    BridgeHttp(File tokenFile, int port) { this.tokenFile = tokenFile; this.port = port; }

    public synchronized void start() {
        if (listener != null && listener.isAlive()) return;
        listener = new Thread(this::loop, "dsh-bridge");
        listener.setDaemon(true);
        listener.start();
    }

    synchronized boolean isListening() {
        return server != null && server.isBound() && !server.isClosed();
    }

    public synchronized void stop() {
        if (listener != null) listener.interrupt();
        listener = null;
        close(server);
        server = null;
        for (Map.Entry<Socket, Thread> client : clients.entrySet()) {
            client.getValue().interrupt();
            close(client.getKey());
        }
    }

    private static void close(Closeable resource) {
        if (resource != null) try { resource.close(); } catch (IOException ignored) {}
    }

    private void loop() {
        Thread self = Thread.currentThread();
        while (listener == self) {
            try (ServerSocket bound = new ServerSocket()) {
                synchronized (this) {
                    if (listener != self) return;
                    server = bound;
                }
                bound.setReuseAddress(true);
                bound.bind(new InetSocketAddress("127.0.0.1", port), MAX_CLIENTS);
                while (listener == self) dispatch(bound.accept());
            } catch (IOException e) {
                if (listener != self) return;
                try { Thread.sleep(1000); } catch (InterruptedException done) { return; }
            }
        }
    }

    private synchronized void dispatch(Socket socket) {
        if (listener != Thread.currentThread() || clients.size() >= MAX_CLIENTS) {
            close(socket);
            return;
        }
        Thread worker = new Thread(() -> {
            try { handle(socket); }
            finally { synchronized (this) { clients.remove(socket); } }
        }, "dsh-bridge-conn");
        worker.setDaemon(true);
        clients.put(socket, worker);
        worker.start();
    }

    private void handle(Socket socket) {
        try (Socket c = socket) {
            c.setSoTimeout(5000);
            DataInputStream in = new DataInputStream(new BufferedInputStream(c.getInputStream()));
            Writer out = new BufferedWriter(new OutputStreamWriter(c.getOutputStream(), StandardCharsets.UTF_8));
            try {
                String[] request = readLine(in, 2048).split(" ");
                if (request.length != 3) throw new BadRequest();
                Map<String, String> headers = new HashMap<>();
                int left = MAX_HEADERS;
                while (true) {
                    String line = readLine(in, left);
                    if (line.isEmpty()) break;
                    left -= line.length() + 2;
                    int colon = line.indexOf(':');
                    if (colon <= 0 || headers.size() >= 64) throw new BadRequest();
                    String key = line.substring(0, colon).trim().toLowerCase(Locale.ROOT);
                    if (headers.put(key, line.substring(colon + 1).trim()) != null) throw new BadRequest();
                }
                if ("GET".equals(request[0]) && "/health".equals(request[1])) {
                    boolean binder = ShizukuExec.binderReady();
                    boolean granted = binder && ShizukuExec.hasPermission();
                    boolean configured = !readToken().isEmpty();
                    status(out, 200);
                    out.write("{\"ok\":" + (granted && configured) + ",\"binderReady\":" + binder
                            + ",\"permission\":" + granted + ",\"tokenReady\":" + configured + "}");
                } else if ("POST".equals(request[0]) && "/exec".equals(request[1])) {
                    handleExec(in, out, headers);
                } else {
                    error(out, 404, "not found");
                }
            } catch (BadRequest | CharacterCodingException | EOFException | NumberFormatException e) {
                error(out, 400, "invalid bridge request");
            }
            out.flush();
        } catch (IOException ignored) {
            // Remote client cancelled, timed out or the service was stopped.
        }
    }

    private void handleExec(DataInputStream in, Writer out, Map<String, String> headers) throws IOException {
        String expected = readToken();
        String token = headers.get("x-dsh-token");
        if (expected.isEmpty() || token == null || !MessageDigest.isEqual(
                expected.getBytes(StandardCharsets.UTF_8), token.getBytes(StandardCharsets.UTF_8))) {
            error(out, 401, "unauthorized");
            return;
        }
        if (headers.containsKey("transfer-encoding")) throw new BadRequest();
        String cmd = headers.get("x-dsh-cmd");
        int len = Integer.parseInt(headers.getOrDefault("content-length", "0"));
        if (len < 0) throw new BadRequest();
        if (len > (cmd == null ? MAX_COMMAND : MAX_STDIN)) {
            error(out, 413, "bridge request too large");
            return;
        }
        int timeout = Integer.parseInt(headers.getOrDefault("x-dsh-timeout-ms",
                headers.getOrDefault("x-dsh-timeout", "120000")));
        timeout = timeout <= 0 ? 120000 : Math.min(timeout, 300000);
        byte[] body = new byte[len];
        in.readFully(body);
        if (cmd == null) {
            cmd = decode(body);
            body = null;
        }
        if (cmd.trim().isEmpty() || cmd.indexOf('\0') >= 0) throw new BadRequest();
        if (!ShizukuExec.binderReady()) {
            error(out, 503, "Shizuku 未连接，请启动 Shizuku 后重新打开 DSH Phone");
            return;
        }
        if (!ShizukuExec.hasPermission()) {
            error(out, 503, "请在 Shizuku 中授权 DSH Phone");
            return;
        }
        ShizukuExec.Result result;
        // Older clients do not set this header. Check as late as possible,
        // after body reads and binder checks which can themselves be delayed.
        String startBy = headers.get("x-dsh-start-by-ms");
        if (startBy != null && Long.parseLong(startBy) <= System.currentTimeMillis()) {
            error(out, 408, "请求已过期，未执行。请回到 DSH Phone 并重新核实当前页面。");
            return;
        }
        try {
            result = ShizukuExec.exec(cmd, body, timeout);
        } catch (Exception e) {
            error(out, 503, "Shizuku 执行失败 (" + e.getClass().getSimpleName() + ")");
            return;
        }
        respond(out, 200, result.code, result.out, result.err);
    }

    private String readToken() {
        long length = tokenFile.length();
        if (length <= 0 || length > 1024) return "";
        try (DataInputStream in = new DataInputStream(new FileInputStream(tokenFile))) {
            byte[] bytes = new byte[(int) length];
            in.readFully(bytes);
            return decode(bytes).trim();
        } catch (IOException e) { return ""; }
    }

    private static final class BadRequest extends IOException {}

    private static String decode(byte[] bytes) throws CharacterCodingException {
        return StandardCharsets.UTF_8.newDecoder().decode(ByteBuffer.wrap(bytes)).toString();
    }

    private static String readLine(DataInputStream in, int limit) throws IOException {
        ByteArrayOutputStream bytes = new ByteArrayOutputStream();
        while (bytes.size() < limit) {
            int c = in.readUnsignedByte();
            if (c == '\r') {
                if (in.readUnsignedByte() != '\n') throw new BadRequest();
                break;
            }
            if (c == '\n') break;
            if (c < 32 && c != '\t') throw new BadRequest();
            bytes.write(c);
        }
        if (bytes.size() >= limit) throw new BadRequest();
        return decode(bytes.toByteArray());
    }

    private static void status(Writer out, int code) throws IOException {
        // A close-delimited HTTP response lets us stream large screenshots as
        // JSON without building multiple full-size escaped copies on Android.
        out.write("HTTP/1.1 " + code + (code == 200 ? " OK" : " Error")
                + "\r\nContent-Type: application/json; charset=utf-8\r\nCache-Control: no-store"
                + "\r\nConnection: close\r\n\r\n");
    }

    private static void error(Writer out, int status, String message) throws IOException {
        respond(out, status, -1, "", message);
    }

    private static void respond(Writer out, int status, int code, String stdout, String stderr) throws IOException {
        status(out, status);
        out.write("{\"ok\":" + (code == 0) + ",\"exitCode\":" + code + ",\"stdout\":\"");
        escape(out, stdout);
        out.write("\",\"stderr\":\"");
        escape(out, stderr);
        out.write("\"}");
    }

    private static final String HEX = "0123456789abcdef";
    private static void escape(Writer out, String text) throws IOException {
        int start = 0;
        for (int i = 0; i < text.length(); i++) {
            char c = text.charAt(i);
            if (c >= 32 && c != '"' && c != '\\') continue;
            out.write(text, start, i - start);
            if (c >= 32) {
                out.write('\\');
                out.write(c);
            } else if (c == '\n') out.write("\\n");
            else if (c == '\r') out.write("\\r");
            else if (c == '\t') out.write("\\t");
            else {
                out.write("\\u00");
                out.write(HEX.charAt(c >> 4));
                out.write(HEX.charAt(c & 15));
            }
            start = i + 1;
        }
        out.write(text, start, text.length() - start);
    }
}
