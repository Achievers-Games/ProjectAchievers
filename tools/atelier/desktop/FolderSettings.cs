namespace Atelier.Desktop;

internal sealed class FolderSettings : Form
{
    private readonly TextBox inbox = new() { Dock = DockStyle.Fill };
    private readonly TextBox output = new() { Dock = DockStyle.Fill };

    internal FolderSettings(WorkshopFolders folders)
    {
        Folders = folders;
        Text = "Dossiers de l’atelier";
        ClientSize = new Size(640, 130);
        FormBorderStyle = FormBorderStyle.FixedDialog;
        StartPosition = FormStartPosition.CenterParent;
        ShowInTaskbar = false;
        MinimizeBox = MaximizeBox = false;

        var layout = new TableLayoutPanel { Dock = DockStyle.Fill, Padding = new Padding(12), ColumnCount = 3, RowCount = 3 };
        layout.ColumnStyles.Add(new ColumnStyle(SizeType.AutoSize));
        layout.ColumnStyles.Add(new ColumnStyle(SizeType.Percent, 100));
        layout.ColumnStyles.Add(new ColumnStyle(SizeType.AutoSize));
        layout.RowStyles.Add(new RowStyle(SizeType.AutoSize));
        layout.RowStyles.Add(new RowStyle(SizeType.AutoSize));
        layout.RowStyles.Add(new RowStyle(SizeType.Percent, 100));
        AddFolder(layout, 0, "Entrée", inbox, folders.Inbox);
        AddFolder(layout, 1, "Sortie", output, folders.Output);
        var actions = new FlowLayoutPanel { FlowDirection = FlowDirection.RightToLeft, Dock = DockStyle.Fill };
        var apply = new Button { Text = "Appliquer", AutoSize = true };
        var cancel = new Button { Text = "Annuler", AutoSize = true, DialogResult = DialogResult.Cancel };
        actions.Controls.AddRange([apply, cancel]);
        layout.Controls.Add(actions, 0, 2);
        layout.SetColumnSpan(actions, 3);
        Controls.Add(layout);

        AcceptButton = apply;
        CancelButton = cancel;
        apply.Click += (_, _) => Apply();
    }

    internal WorkshopFolders Folders { get; private set; }

    private void AddFolder(TableLayoutPanel layout, int row, string label, TextBox field, string path)
    {
        field.Text = path;
        field.AccessibleName = $"Dossier de {label.ToLowerInvariant()}";
        var choose = new Button { Text = "Parcourir…", AutoSize = true };
        choose.Click += (_, _) =>
        {
            using var dialog = new FolderBrowserDialog { SelectedPath = field.Text };
            if (dialog.ShowDialog(this) == DialogResult.OK) field.Text = dialog.SelectedPath;
        };
        layout.Controls.Add(new Label { Text = label, AutoSize = true, Anchor = AnchorStyles.Left }, 0, row);
        layout.Controls.Add(field, 1, row);
        layout.Controls.Add(choose, 2, row);
    }

    private void Apply()
    {
        try
        {
            var inputPath = Normalize(inbox.Text);
            var outputPath = Normalize(output.Text);
            if (string.Equals(inputPath, outputPath, StringComparison.OrdinalIgnoreCase))
                throw new ArgumentException("Choisissez deux dossiers distincts.");
            Folders = new(inputPath, outputPath);
            DialogResult = DialogResult.OK;
        }
        catch (ArgumentException error)
        {
            MessageBox.Show(this, error.Message, Text, MessageBoxButtons.OK, MessageBoxIcon.Warning);
        }
    }

    private static string Normalize(string path)
    {
        if (!Path.IsPathFullyQualified(path.Trim()))
            throw new ArgumentException("Indiquez le chemin complet de chaque dossier.");
        return Path.TrimEndingDirectorySeparator(Path.GetFullPath(path.Trim()));
    }
}
