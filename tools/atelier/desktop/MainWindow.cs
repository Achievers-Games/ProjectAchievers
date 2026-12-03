using System.Diagnostics;
using System.Net;
using System.Text.Json;
using Microsoft.Web.WebView2.Core;
using Microsoft.Web.WebView2.WinForms;

namespace Atelier.Desktop;

internal sealed record WorkshopFolders(string Inbox, string Output);

internal sealed class MainWindow : Form
{
    private readonly string data;
    private readonly string settings;
    private readonly WebView2 view = new() { Dock = DockStyle.Fill, Visible = false };
    private readonly Label loading = new()
    {
        Dock = DockStyle.Fill,
        TextAlign = ContentAlignment.MiddleCenter,
        Padding = new Padding(30),
    };
    private readonly MenuStrip menu = new();
    private WorkshopFolders folders;
    private WorkshopEngine? engine;
    private bool working;
    private bool closing;
    private bool allowClose;

    internal MainWindow(string data)
    {
        this.data = data;
        settings = Path.Combine(data, "dossiers.json");
        folders = File.Exists(settings)
            ? JsonSerializer.Deserialize<WorkshopFolders>(File.ReadAllText(settings))
                ?? throw new IOException("Les dossiers de l’atelier sont illisibles.")
            : new(Path.Combine(data, "entree"), Path.Combine(data, "sortie"));

        Text = "Atelier des cartes";
        Size = new Size(1440, 960);
        MinimumSize = new Size(940, 620);
        StartPosition = FormStartPosition.CenterScreen;
        view.DefaultBackgroundColor = Color.FromArgb(22, 24, 28);
        var files = new ToolStripMenuItem("Fichier");
        files.DropDownItems.Add("Importer des images…", null, async (_, _) => await ImportImages());
        files.DropDownItems.Add("Importer un dossier v2…", null, async (_, _) => await ImportV2(false));
        files.DropDownItems.Add("Comparer un dossier v2…", null, async (_, _) => await ImportV2(true));
        files.DropDownItems.Add("Afficher le dossier d’entrée", null, (_, _) => OpenFolder(folders.Inbox));
        files.DropDownItems.Add("Afficher le dossier de sortie", null, (_, _) => OpenFolder(folders.Output));
        files.DropDownItems.Add(new ToolStripSeparator());
        files.DropDownItems.Add("Choisir les dossiers…", null, async (_, _) => await ChooseFolders());
        files.DropDownItems.Add(new ToolStripSeparator());
        files.DropDownItems.Add("Quitter", null, (_, _) => Close());
        menu.Items.Add(files);
        MainMenuStrip = menu;
        Controls.Add(view);
        Controls.Add(loading);
        Controls.Add(menu);
        Shown += async (_, _) => await Initialize();
        FormClosing += ConfirmClose;
        FormClosed += (_, _) => engine?.Dispose();
    }

    private async Task Initialize()
    {
        SetWorking(true);
        loading.Text = "Ouverture de l’atelier…";
        try
        {
            var environment = await CoreWebView2Environment.CreateAsync(
                userDataFolder: Path.Combine(data, "webview"));
            await view.EnsureCoreWebView2Async(environment);
            var web = view.CoreWebView2;
            web.Settings.AreDefaultContextMenusEnabled = false;
            web.Settings.AreDevToolsEnabled = false;
            web.Settings.AreBrowserAcceleratorKeysEnabled = false;
            web.NavigationStarting += (_, e) => e.Cancel = engine?.Owns(e.Uri) != true;
            web.NewWindowRequested += (_, e) => e.Handled = true;
            web.AddWebResourceRequestedFilter("*", CoreWebView2WebResourceContext.All,
                CoreWebView2WebResourceRequestSourceKinds.All);
            web.WebResourceRequested += (_, e) =>
            {
                if (engine is { } current && current.Owns(e.Request.Uri))
                    e.Request.Headers.SetHeader(WorkshopEngine.SessionHeader, current.Token);
                else
                    e.Response = environment.CreateWebResourceResponse(null, (int)HttpStatusCode.Forbidden, "Forbidden", "");
            };
            web.NavigationCompleted += (_, e) =>
            {
                if (e.IsSuccess)
                {
                    loading.Hide();
                    view.Show();
                }
                else
                    loading.Text = $"L’interface n’a pas pu être chargée.\n{e.WebErrorStatus}";
            };
            await OpenWorkshop(folders);
        }
        catch (WebView2RuntimeNotFoundException)
        {
            loading.Text = "Installez Microsoft Edge WebView2 Runtime, puis relancez l’atelier.";
        }
        catch (Exception error)
        {
            loading.Text = error.Message;
        }
        finally
        {
            SetWorking(false);
        }
    }

    private async Task OpenWorkshop(WorkshopFolders replacement)
    {
        Directory.CreateDirectory(replacement.Inbox);
        Directory.CreateDirectory(replacement.Output);
        view.Hide();
        loading.Text = "Démarrage du moteur local…";
        loading.Show();

        engine?.Dispose();
        engine = null;
        engine = await WorkshopEngine.StartAsync(replacement, data);
        folders = replacement;
        view.CoreWebView2.Navigate(engine.Origin.AbsoluteUri);
    }

    private async Task ChooseFolders()
    {
        if (view.CoreWebView2 is null) return;
        using var picker = new FolderSettings(folders);
        if (picker.ShowDialog(this) != DialogResult.OK) return;
        var replacement = picker.Folders;
        if (replacement == folders) return;

        try
        {
            if (!await CanLeave()) return;
            SetWorking(true);
            await OpenWorkshop(replacement);
            var pending = settings + ".tmp";
            File.WriteAllText(pending, JsonSerializer.Serialize(folders));
            File.Move(pending, settings, overwrite: true);
        }
        catch (Exception error)
        {
            if (engine is null) loading.Text = error.Message;
            ShowError(error.Message);
        }
        finally
        {
            SetWorking(false);
        }
    }

    private void OpenFolder(string folder)
    {
        try
        {
            Directory.CreateDirectory(folder);
            Process.Start(new ProcessStartInfo(folder) { UseShellExecute = true })?.Dispose();
        }
        catch (Exception error)
        {
            ShowError(error.Message);
        }
    }

    private async Task ImportV2(bool compare)
    {
        if (engine is not { IsRunning: true } current) return;
        using var picker = new FolderBrowserDialog
        {
            Description = compare ? "Choisir les cartes v2 à comparer" : "Choisir une carte v2 ou un lot",
            UseDescriptionForTitle = true,
        };
        if (picker.ShowDialog(this) != DialogResult.OK) return;
        SetWorking(true);
        try { await current.ImportV2(picker.SelectedPath, compare); }
        catch (Exception error) { ShowError(error.Message); }
        finally { SetWorking(false); }
    }

    private async Task ImportImages()
    {
        using var picker = new OpenFileDialog
        {
            Title = "Importer des illustrations",
            Filter = "Images|*.jpg;*.jpeg;*.png;*.webp",
            Multiselect = true,
        };
        if (picker.ShowDialog(this) != DialogResult.OK) return;

        SetWorking(true);
        try
        {
            var inbox = folders.Inbox;
            await Task.Run(() =>
            {
                Directory.CreateDirectory(inbox);
                foreach (var image in picker.FileNames)
                    CopyToInbox(image, inbox);
            });
        }
        catch (Exception error)
        {
            ShowError(error.Message);
        }
        finally
        {
            SetWorking(false);
        }
    }

    private static void CopyToInbox(string source, string inbox)
    {
        if (string.Equals(Path.GetDirectoryName(source), inbox, StringComparison.OrdinalIgnoreCase)) return;
        var stem = Path.GetFileNameWithoutExtension(source);
        var extension = Path.GetExtension(source);
        var filename = Path.GetFileName(source);
        string[] places = [inbox, Path.Combine(inbox, "traitées"), Path.Combine(inbox, "rejetées")];
        for (var index = 2; places.Any(place => File.Exists(Path.Combine(place, filename))); index++)
            filename = $"{stem}-{index}{extension}";

        var pending = Path.Combine(inbox, $".{Guid.NewGuid():N}.tmp");
        try
        {
            File.Copy(source, pending);
            File.Move(pending, Path.Combine(inbox, filename));
        }
        finally
        {
            File.Delete(pending);
        }
    }

    private async Task<bool> CanLeave()
    {
        if (!view.Visible || engine?.IsRunning != true) return true;
        var state = await view.ExecuteScriptAsync("window.atelierCloseState?.()");
        if (state == "\"busy\"")
        {
            MessageBox.Show(this, "Attendez la fin du calcul en cours.", Text);
            return false;
        }
        return state != "\"dirty\"" || MessageBox.Show(this,
            "Des retouches sont en cours. Les abandonner ?", Text,
            MessageBoxButtons.YesNo, MessageBoxIcon.Warning, MessageBoxDefaultButton.Button2) == DialogResult.Yes;
    }

    private async void ConfirmClose(object? sender, FormClosingEventArgs e)
    {
        if (allowClose || e.CloseReason == CloseReason.WindowsShutDown) return;
        e.Cancel = true;
        if (working || closing) return;
        closing = true;
        await Task.Yield();
        try
        {
            if (await CanLeave())
            {
                allowClose = true;
                Close();
            }
        }
        catch (Exception error)
        {
            ShowError(error.Message);
        }
        finally
        {
            closing = false;
        }
    }

    private void SetWorking(bool value)
    {
        working = value;
        menu.Enabled = !value;
    }

    private void ShowError(string message) =>
        MessageBox.Show(this, message, Text, MessageBoxButtons.OK, MessageBoxIcon.Error);
}
