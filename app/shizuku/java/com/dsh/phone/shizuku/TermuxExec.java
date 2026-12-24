package com.dsh.phone.shizuku;

import android.app.Activity;
import android.app.PendingIntent;
import android.content.ComponentName;
import android.content.Context;
import android.content.Intent;
import android.os.Build;
import android.os.Bundle;

import java.util.concurrent.CompletableFuture;
import java.util.concurrent.ConcurrentHashMap;
import java.util.concurrent.ExecutionException;
import java.util.concurrent.ThreadLocalRandom;
import java.util.concurrent.TimeUnit;
import java.util.concurrent.TimeoutException;
import java.util.concurrent.atomic.AtomicInteger;

/**
 * RUN_COMMAND intent executor (termux-app v0.118.3).
 *
 * Termux supplies the result when sending a one-shot PendingIntent. Each call
 * has its own identity so late broadcasts cannot complete a later deployment.
 */
public final class TermuxExec {

    public static final String ACTION_RUN_COMMAND = "com.termux.RUN_COMMAND";
    public static final String RUN_COMMAND_SERVICE = "com.termux.app.RunCommandService";

    public static final String EXTRA_COMMAND_PATH = "com.termux.RUN_COMMAND_PATH";
    public static final String EXTRA_ARGUMENTS = "com.termux.RUN_COMMAND_ARGUMENTS";
    public static final String EXTRA_STDIN = "com.termux.RUN_COMMAND_STDIN";
    public static final String EXTRA_WORKDIR = "com.termux.RUN_COMMAND_WORKDIR";
    public static final String EXTRA_BACKGROUND = "com.termux.RUN_COMMAND_BACKGROUND";
    public static final String EXTRA_PENDING_INTENT = "com.termux.RUN_COMMAND_PENDING_INTENT";

    // Result bundle keys (termux-shared ResultSender / PluginUtils).
    public static final String RESULT_BUNDLE = "result";
    public static final String RESULT_STDOUT = "stdout";
    public static final String RESULT_STDERR = "stderr";
    public static final String RESULT_EXIT_CODE = "exitCode";
    public static final String RESULT_ERR = "err";
    public static final String RESULT_ERRMSG = "errmsg";

    public static final String TERMUX_SH = "/data/data/com.termux/files/usr/bin/sh";
    public static final String TERMUX_BASH = "/data/data/com.termux/files/usr/bin/bash";
    public static final String TERMUX_HOME = "/data/data/com.termux/files/home";

    public static final class Result {
        public final boolean delivered;
        public final int exitCode;
        public final int errCode;
        public final String stdout;
        public final String stderr;
        public final String errmsg;
        Result(boolean d, int c, int e, String o, String er, String m) {
            delivered = d; exitCode = c; errCode = e; stdout = o; stderr = er; errmsg = m;
        }
        public boolean ok() { return delivered && errCode == Activity.RESULT_OK && exitCode == 0; }
    }

    private static final AtomicInteger NEXT_ID = new AtomicInteger(ThreadLocalRandom.current().nextInt());
    private static final ConcurrentHashMap<String, CompletableFuture<Bundle>> PENDING = new ConcurrentHashMap<>();

    static void deliver(String action, Bundle resultBundle) {
        if (action == null) return;
        CompletableFuture<Bundle> target = PENDING.remove(action);
        if (target != null) target.complete(resultBundle);
    }

    public static Result exec(Context ctx, String commandPath, String[] args, String stdin,
                              String workdir, boolean background, int timeoutMs) {
        int id = NEXT_ID.incrementAndGet();
        String action = ctx.getPackageName() + ".TERMUX_RESULT." + id;
        CompletableFuture<Bundle> result = new CompletableFuture<>();
        PENDING.put(action, result);
        PendingIntent pi = null;
        try {
            Intent i = new Intent(ACTION_RUN_COMMAND);
            i.setComponent(new ComponentName("com.termux", RUN_COMMAND_SERVICE));
            i.putExtra(EXTRA_COMMAND_PATH, commandPath);
            if (args != null) i.putExtra(EXTRA_ARGUMENTS, args);
            if (stdin != null) i.putExtra(EXTRA_STDIN, stdin);
            if (workdir != null) i.putExtra(EXTRA_WORKDIR, workdir);
            i.putExtra(EXTRA_BACKGROUND, background);

            // FLAG_IMMUTABLE discards the result extras supplied by Termux.
            int flags = PendingIntent.FLAG_ONE_SHOT;
            if (Build.VERSION.SDK_INT >= 31) flags |= PendingIntent.FLAG_MUTABLE;
            pi = PendingIntent.getBroadcast(ctx, id,
                    new Intent(ctx, TermuxResultReceiver.class).setAction(action), flags);
            i.putExtra(EXTRA_PENDING_INTENT, pi);

            ComponentName started = Build.VERSION.SDK_INT >= 26 ? ctx.startForegroundService(i) : ctx.startService(i);
            if (started == null) {
                return new Result(false, -1, -1, "", "", "Termux RUN_COMMAND 服务未安装或不可用");
            }

            Bundle b = result.get(timeoutMs, TimeUnit.MILLISECONDS);
            if (b == null) {
                return new Result(false, -1, -1, "", "", "Termux 未返回命令结果");
            }
            String out = b.getString(RESULT_STDOUT);
            String err = b.getString(RESULT_STDERR);
            int exit = b.getInt(RESULT_EXIT_CODE, -1);
            int errCode = b.getInt(RESULT_ERR, Activity.RESULT_OK);
            String errmsg = b.getString(RESULT_ERRMSG);
            return new Result(true, exit, errCode,
                    out == null ? "" : out, err == null ? "" : err, errmsg);
        } catch (InterruptedException e) {
            Thread.currentThread().interrupt();
            return new Result(false, -1, -1, "", "", "Termux 命令等待已取消");
        } catch (TimeoutException e) {
            return new Result(false, -1, -1, "", "", "Termux 未在 " + timeoutMs + "ms 内回传结果，命令可能仍在运行");
        } catch (SecurityException e) {
            return new Result(false, -1, -1, "", "", "请授予在 Termux 中运行命令的权限，并开启 allow-external-apps");
        } catch (ExecutionException | RuntimeException e) {
            return new Result(false, -1, -1, "", "", "Termux RUN_COMMAND 失败 (" + e.getClass().getSimpleName() + ")");
        } finally {
            PENDING.remove(action);
            if (pi != null) pi.cancel();
        }
    }

    /** Run a shell one-liner in Termux (background mode, clean stdout/stderr). */
    public static Result sh(Context ctx, String script, int timeoutMs) {
        return exec(ctx, TERMUX_SH, new String[]{"-c", script}, null, TERMUX_HOME, true, timeoutMs);
    }
}
