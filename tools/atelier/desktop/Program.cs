namespace Atelier.Desktop;

internal static class Program
{
    [STAThread]
    private static void Main()
    {
        ApplicationConfiguration.Initialize();
        using var instance = new Mutex(true, @"Local\Achievers.Atelier.Desktop", out var first);
        if (!first)
        {
            MessageBox.Show("L’Atelier des cartes est déjà ouvert.", "Atelier des cartes");
            return;
        }

        var data = Environment.GetEnvironmentVariable("ACHIEVERS_ATELIER_DATA")
            ?? Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData), "Achievers", "Atelier");
        try
        {
            Directory.CreateDirectory(data);
            Application.Run(new MainWindow(data));
        }
        catch (Exception error)
        {
            MessageBox.Show(error.Message, "Atelier des cartes", MessageBoxButtons.OK, MessageBoxIcon.Error);
        }
    }
}
