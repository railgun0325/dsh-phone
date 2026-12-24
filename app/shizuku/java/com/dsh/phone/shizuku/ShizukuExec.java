package com.dsh.phone.shizuku;

import android.content.pm.PackageManager;

import java.io.ByteArrayOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;
import java.lang.reflect.InvocationTargetException;
import java.lang.reflect.Method;
import java.util.concurrent.TimeUnit;
import java.util.concurrent.atomic.AtomicInteger;

import rikka.shizuku.Shizuku;

/** Synchronous adb-shell command runner. Never log commands or their streams. */
public final class ShizukuExec {
    private static final int OUTPUT_LIMIT = 16 * 1024 * 1024;

    public static final class Result {
        public final int code;
        public final String out;
        public final String err;
        Result(int code, String out, String err) { this.code = code; this.out = out; this.err = err; }
        public boolean ok() { return code == 0; }
    }

    private ShizukuExec() {}

    public static boolean binderReady() {
        try { return Shizuku.pingBinder(); } catch (RuntimeException e) { return false; }
    }

    public static boolean hasPermission() {
        try {
            return Shizuku.checkSelfPermission() == PackageManager.PERMISSION_GRANTED;
        } catch (RuntimeException e) { return false; }
    }

    // In the pinned Shizuku API 13.1.5 this legacy method is private.
    private static Process newProcess(String[] cmd) throws Exception {
        Method m = Shizuku.class.getDeclaredMethod("newProcess",
                String[].class, String[].class, String.class);
        m.setAccessible(true);
        try {
            return (Process) m.invoke(null, cmd, null, null);
        } catch (InvocationTargetException e) {
            throw new IOException("无法启动 Shizuku 命令 (" + e.getCause().getClass().getSimpleName() + ")");
        }
    }

    public static Result exec(String cmd, int timeoutMs) throws Exception {
        return exec(cmd, null, timeoutMs);
    }

    /** Poll exitValue: remote timed waits can stall on some Android builds.
     * Pump stdout/stderr concurrently so a full pipe cannot block termination. */
    public static Result exec(String cmd, byte[] stdin, int timeoutMs) throws Exception {
        if (!binderReady()) throw new IllegalStateException("Shizuku 未连接");
        if (!hasPermission()) throw new SecurityException("Shizuku 未授权");
        if (Thread.currentThread().isInterrupted()) throw new InterruptedException();
        long deadline = System.nanoTime() + TimeUnit.MILLISECONDS.toNanos(timeoutMs);
        Process p = newProcess(new String[]{"sh", "-c", cmd});
        boolean exited = false;
        try (InputStream in = p.getInputStream();
             InputStream err = p.getErrorStream();
             OutputStream os = p.getOutputStream()) {
            AtomicInteger remaining = new AtomicInteger(OUTPUT_LIMIT);
            Pump stdout = new Pump(in, remaining);
            Pump stderr = new Pump(err, remaining);
            Thread feeder = new Thread(() -> {
                try (OutputStream input = os) {
                    if (stdin != null && stdin.length > 0) input.write(stdin);
                } catch (IOException ignored) {
                    // The child may exit without consuming its input.
                }
            }, "dsh-stdin");
            feeder.setDaemon(true);
            stdout.start();
            stderr.start();
            feeder.start();

            int code = -1;
            while (remaining.get() >= 0 && System.nanoTime() < deadline) {
                try {
                    code = p.exitValue();
                    exited = true;
                    break;
                } catch (IllegalArgumentException running) {
                    // Some Shizuku versions map a remote IllegalThreadStateException
                    // to its parent IllegalArgumentException.
                    Thread.sleep(40);
                }
            }
            if (exited) {
                stdout.join(1500);
                stderr.join(1500);
            }
            if (remaining.get() < 0) return new Result(-1, "", "Shizuku 输出超过 16 MiB");
            if (!exited) return new Result(-1, "", "Shizuku timeout after " + timeoutMs + "ms");
            if (stdout.isAlive() || stderr.isAlive() || stdout.failed || stderr.failed) {
                return new Result(-1, "", "Shizuku 输出读取不完整");
            }
            return new Result(code, stdout.buffer.toString("UTF-8"), stderr.buffer.toString("UTF-8"));
        } finally {
            if (!exited) {
                try { p.destroy(); } catch (RuntimeException ignored) {}
            }
        }
    }

    private static final class Pump extends Thread {
        final ByteArrayOutputStream buffer = new ByteArrayOutputStream();
        private final InputStream stream;
        private final AtomicInteger remaining;
        boolean failed;

        Pump(InputStream stream, AtomicInteger remaining) {
            super("dsh-output");
            this.stream = stream;
            this.remaining = remaining;
            setDaemon(true);
        }

        @Override public void run() {
            try {
                byte[] chunk = new byte[8192];
                int n;
                while ((n = stream.read(chunk)) >= 0) {
                    if (remaining.addAndGet(-n) < 0) break;
                    buffer.write(chunk, 0, n);
                }
            } catch (IOException ignored) { failed = true; }
        }
    }
}
