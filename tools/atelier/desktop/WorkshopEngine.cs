using System.Diagnostics;
using System.Net;
using System.Net.Http.Json;
using System.Security.Cryptography;
using System.Text;

namespace Atelier.Desktop;

internal sealed class WorkshopEngine : IDisposable
{
    internal const string SessionHeader = "X-Atelier-Session";
    private static readonly HttpClient Http = new(new HttpClientHandler
    {
        UseProxy = false,
        AllowAutoRedirect = false,
    });
    private readonly Process process;

    private WorkshopEngine(Process process, string token, int port)
    {
        this.process = process;
        Token = token;
        Origin = new Uri($"http://127.0.0.1:{port}/");
    }

    internal string Token { get; }
    internal Uri Origin { get; }
    internal bool IsRunning => !process.HasExited;

    internal static async Task<WorkshopEngine> StartAsync(WorkshopFolders folders, string data)
    {
        var python = Environment.GetEnvironmentVariable("ACHIEVERS_ATELIER_PYTHON")
            ?? Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.UserProfile),
                ".venvs", "cards", "Scripts", "python.exe");
        if (!File.Exists(python))
            throw new FileNotFoundException($"Environnement Python des cartes introuvable.\n{python}");

        var entry = Path.Combine(AppContext.BaseDirectory, "engine", "tools", "atelier", "server.py");
        var token = Convert.ToHexString(RandomNumberGenerator.GetBytes(32));
        var launch = new ProcessStartInfo(python)
        {
            WorkingDirectory = data,
            UseShellExecute = false,
            CreateNoWindow = true,
            RedirectStandardInput = true,
            RedirectStandardOutput = true,
            RedirectStandardError = true,
            StandardOutputEncoding = Encoding.UTF8,
            StandardErrorEncoding = Encoding.UTF8,
        };
        foreach (var argument in new[] { "-B", "-I", "-u", "-X", "utf8", "-X", "faulthandler", entry, "--desktop",
                     "--entree", folders.Inbox, "--sortie", folders.Output })
            launch.ArgumentList.Add(argument);
        launch.Environment["ACHIEVERS_ATELIER_SESSION"] = token;

        var log = Path.Combine(data, "moteur.log");
        var logLock = new object();
        void WriteLog(string line)
        {
            lock (logLock)
                try { File.AppendAllText(log, line + Environment.NewLine); }
                catch (IOException) { }
        }

        var port = new TaskCompletionSource<int>(TaskCreationOptions.RunContinuationsAsynchronously);
        var process = new Process { StartInfo = launch, EnableRaisingEvents = true };
        process.OutputDataReceived += (_, e) =>
        {
            const string prefix = "ATELIER_PORT=";
            if (e.Data is { } line)
            {
                if (line.StartsWith(prefix) && int.TryParse(line.AsSpan(prefix.Length), out var value))
                    port.TrySetResult(value);
                else
                    WriteLog(line);
            }
        };
        process.ErrorDataReceived += (_, e) =>
        {
            if (e.Data is { } line) WriteLog(line);
        };
        process.Exited += (_, _) => port.TrySetException(new IOException("Le moteur s’est arrêté."));

        using var timeout = new CancellationTokenSource(TimeSpan.FromSeconds(35));
        try
        {
            if (!process.Start()) throw new IOException("Le moteur n’a pas démarré.");
            process.BeginOutputReadLine();
            process.BeginErrorReadLine();
            var engine = new WorkshopEngine(process, token, await port.Task.WaitAsync(timeout.Token));
            await engine.WaitUntilReady(timeout.Token);
            return engine;
        }
        catch (Exception error)
        {
            Stop(process);
            throw new IOException($"Impossible de démarrer le moteur.\n{error.Message}\nJournal : {log}", error);
        }
    }

    private async Task WaitUntilReady(CancellationToken cancellation)
    {
        while (IsRunning)
        {
            using var request = new HttpRequestMessage(HttpMethod.Get, Origin);
            request.Headers.Add(SessionHeader, Token);
            try
            {
                using var response = await Http.SendAsync(request, HttpCompletionOption.ResponseHeadersRead, cancellation);
                if (response.StatusCode == HttpStatusCode.OK) return;
            }
            catch (HttpRequestException) { }
            await Task.Delay(150, cancellation);
        }
        throw new IOException("Le moteur s’est arrêté avant de répondre.");
    }

    internal bool Owns(string address) =>
        Uri.TryCreate(address, UriKind.Absolute, out var uri)
        && uri.Scheme == Origin.Scheme && uri.Host == Origin.Host && uri.Port == Origin.Port;

    internal async Task ImportV2(string folder, bool compare)
    {
        using var request = new HttpRequestMessage(HttpMethod.Post, new Uri(Origin, "api/import-v2"));
        request.Headers.Add(SessionHeader, Token);
        request.Content = JsonContent.Create(new { folder, compare });
        using var response = await Http.SendAsync(request);
        if (!response.IsSuccessStatusCode)
            throw new IOException(await response.Content.ReadAsStringAsync());
    }

    public void Dispose() => Stop(process);

    private static void Stop(Process child)
    {
        try
        {
            if (child.HasExited) return;
            child.StandardInput.Close();
            if (!child.WaitForExit(2000))
            {
                child.Kill(entireProcessTree: true);
                child.WaitForExit(1000);
            }
        }
        catch (InvalidOperationException) { }
        finally
        {
            child.Dispose();
        }
    }
}
