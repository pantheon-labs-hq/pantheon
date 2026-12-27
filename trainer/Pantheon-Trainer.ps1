# Pantheon trainer window (workshop R133). Windows PowerShell 5.1, STA. Start it with Start-Trainer.cmd.
# Press Start recording, play Warframe (the Simulacrum is ideal), press Stop. While recording, it looks at the Warframe window
# a few times a second (its own picture, also when it is behind other windows), reads the enemy health bar, and saves frames and a log
# to %LOCALAPPDATA%\Pantheon\trainer\<session>\ (the owner allowed the trainer to save screenshots, 2026-11-21).
# It tells the player what it still needs (trainer\curriculum.json), what it sees them doing, and their progress.
# It never clicks, presses keys, hooks or reads the game's memory, and never captures another window.
param(
    [string]$Folder = '',          # default %LOCALAPPDATA%\Pantheon\trainer
    [string[]]$Replay = @(),       # developer check: run a session over saved image files, print it, no window
    [switch]$SelfTest,             # developer check: build the window and its task list without showing it, then exit
    [string]$RenderTo = '',        # with -SelfTest: also draw the window to this PNG (layout check)
    [int]$RenderTab = 0,           # with -RenderTo: which tab to draw (0 Record, 1 Review icons, 2 Screens, 3 Export, 4 OCR audit, 5 Readers, 6 DPS, 7 Snapshots)
    [switch]$SmokeTest             # with -SelfTest: click through every tab, filter and main button (developer check)
)
$ErrorActionPreference = 'Stop'
Import-Module (Join-Path $PSScriptRoot 'Pantheon.Trainer.psm1') -Force
Import-Module (Join-Path $PSScriptRoot '..\helper\Pantheon.PictureData.psm1') -DisableNameChecking   # which readers are proven
Import-PantheonVision
$root = Get-PantheonTrainerFolder -Folder $Folder
# The smoke test clicks through picks and saves: it works on a throwaway copy of the trainer folder (without the
# frames, the dataset's items and reserve frames), never on the owner's answers. (2026-11-22: it had been saving
# picks into the real folder.)
$script:smokeRoot = $null
if ($SelfTest -and $SmokeTest -and $Folder -and ([System.IO.Path]::GetFullPath($root)).StartsWith([System.IO.Path]::GetTempPath(), [StringComparison]::OrdinalIgnoreCase)) {
    # A scratch folder under %TEMP% (a load test) is used as it is: it is a copy already.
    $script:smokeRoot = $root
} elseif ($SelfTest -and $SmokeTest) {
    $script:smokeRoot = Join-Path ([System.IO.Path]::GetTempPath()) ('pantheon-smoke-' + [guid]::NewGuid().ToString('N'))
    if (Test-Path -LiteralPath $root) { & robocopy.exe $root $script:smokeRoot /E /XD frames items reserve /XF window.json /NFL /NDL /NJH /NJS /NP | Out-Null }
    else { [void](New-Item -ItemType Directory -Path $script:smokeRoot -Force) }
    $root = $script:smokeRoot
}

# ---------- Replay (no window) ----------
$replayList = @($Replay | ForEach-Object { $_ -split ',' } | Where-Object { $_ } | ForEach-Object { (Resolve-Path $_).Path })
if ($replayList) {
    $state = New-PantheonTrainerSession -Folder $root -SaveEvery 0
    $t = [DateTimeOffset]::UtcNow.ToUnixTimeMilliseconds()
    # Saved frames are named by their capture time (unix ms): use it, so rates and gaps are real; other files 250 ms apart.
    foreach ($p in $replayList) {
        $stem = [IO.Path]::GetFileNameWithoutExtension($p); $ft = 0L
        $t = if ($stem -match '^\d{13}$' -and [long]::TryParse($stem, [ref]$ft)) { $ft } else { $t + 250 }
        [void](Step-PantheonTrainer -State $state -Bitmap (New-Object System.Drawing.Bitmap($p)) -Now $t)
    }
    Close-PantheonTrainerSession -State $state
    'Replayed {0} frames, saved {1}, bar seen in {2}: {3}' -f $state.Looked, $state.Saved, $state.BarFrames, $state.Dir
    return
}

# ---------- Window ----------
Add-Type -AssemblyName PresentationFramework, PresentationCore, WindowsBase
[xml]$xaml = @'
<Window xmlns="http://schemas.microsoft.com/winfx/2006/xaml/presentation" xmlns:x="http://schemas.microsoft.com/winfx/2006/xaml"
        Title="Pantheon trainer" Width="980" Height="900" MinWidth="760" MinHeight="480" ResizeMode="CanResize" Background="#14121F" Foreground="#E8E2D0"
        FontFamily="Segoe UI" FontSize="14" WindowStartupLocation="CenterScreen">
  <Window.Resources>
    <Style TargetType="TextBlock"><Setter Property="Foreground" Value="#E8E2D0"/></Style>
    <Style x:Key="Dim" TargetType="TextBlock"><Setter Property="Foreground" Value="#9C96A8"/><Setter Property="TextWrapping" Value="Wrap"/></Style>
    <Style x:Key="Label" TargetType="TextBlock"><Setter Property="Foreground" Value="#9C96A8"/><Setter Property="FontSize" Value="11"/><Setter Property="FontWeight" Value="SemiBold"/></Style>
    <Style x:Key="Quiet" TargetType="Button">
      <Setter Property="Background" Value="#24203A"/><Setter Property="Foreground" Value="#E8E2D0"/><Setter Property="BorderBrush" Value="#3A3456"/>
      <Setter Property="Padding" Value="12,6"/><Setter Property="Margin" Value="0,0,8,0"/><Setter Property="Cursor" Value="Hand"/>
    </Style>
    <Style TargetType="TextBox"><Setter Property="Background" Value="#24203A"/><Setter Property="Foreground" Value="#E8E2D0"/><Setter Property="BorderBrush" Value="#3A3456"/><Setter Property="CaretBrush" Value="#E8E2D0"/><Setter Property="Padding" Value="3,1"/></Style>
    <Style x:Key="Pick" TargetType="Button">
      <Setter Property="Background" Value="#24203A"/><Setter Property="Foreground" Value="#E8E2D0"/><Setter Property="BorderBrush" Value="#5A5276"/>
      <Setter Property="HorizontalContentAlignment" Value="Left"/><Setter Property="Padding" Value="8,3"/><Setter Property="Cursor" Value="Hand"/>
      <Setter Property="ToolTip" Value="Click (or Space) to choose; in the menu type a number to jump to it, Space to pick"/>
    </Style>
    <Style x:Key="Card" TargetType="Border">
      <Setter Property="Padding" Value="14,10"/><Setter Property="Background" Value="#1C1930"/><Setter Property="BorderBrush" Value="#3A3456"/>
      <Setter Property="BorderThickness" Value="1"/><Setter Property="CornerRadius" Value="6"/>
    </Style>
  </Window.Resources>
  <DockPanel>
  <Border x:Name="UpdateBanner" DockPanel.Dock="Top" Background="#D9A336" Padding="12,6" Visibility="Collapsed">
    <TextBlock Foreground="#14121F" FontWeight="SemiBold" TextWrapping="Wrap" Text="The trainer was updated. Close it and open it again to use the new version (your answers are saved)."/>
  </Border>
  <TabControl x:Name="Tabs" Background="#14121F" BorderThickness="0" Margin="0,6,0,0">
  <TabItem Header="  Record  ">
  <ScrollViewer VerticalScrollBarVisibility="Auto" HorizontalScrollBarVisibility="Disabled">
  <StackPanel Margin="22,12,22,18">
    <TextBlock Text="PANTHEON TRAINER" FontSize="20" FontWeight="SemiBold" Foreground="#D9A336"/>
    <TextBlock Style="{StaticResource Dim}" Margin="0,4,0,14" Text="Teaches Pantheon to read Warframe's screen. Press Start recording, go to Warframe (the Simulacrum is ideal) and follow the task below; it checks your progress as you play. Press Stop when you are done."/>
    <Grid>
      <Grid.ColumnDefinitions><ColumnDefinition Width="5*"/><ColumnDefinition Width="18"/><ColumnDefinition Width="4*"/></Grid.ColumnDefinitions>
      <StackPanel Grid.Column="0">
        <Button x:Name="StartStop" Content="Start recording" ToolTip="Starts reading the Warframe window, in front or behind other windows; press again to stop and save" FontSize="18" FontWeight="SemiBold" Height="52" Background="#D9A336" Foreground="#14121F" BorderBrush="#F0C060" Cursor="Hand"/>
        <Border x:Name="AfterCard" Style="{StaticResource Card}" Margin="0,14,0,0" BorderBrush="#7FC97F" Visibility="Collapsed">
          <StackPanel>
            <TextBlock Style="{StaticResource Label}" Text="THE RECORDING YOU JUST MADE"/>
            <TextBlock x:Name="AfterText" TextWrapping="Wrap" Margin="0,4,0,6"/>
            <WrapPanel>
              <Button x:Name="AfterScreens" Style="{StaticResource Quiet}" Content="Label its screens" Margin="0,0,8,6" ToolTip="Opens the Screens tab on what needs an answer"/>
              <Button x:Name="AfterIcons" Style="{StaticResource Quiet}" Content="Review its icons" Margin="0,0,8,6" ToolTip="Opens the Review icons tab on what needs an answer"/>
              <Button x:Name="AfterAudit" Style="{StaticResource Quiet}" Content="OCR audit" Margin="0,0,8,6" ToolTip="Opens the OCR audit on this recording"/>
              <Button x:Name="AfterExport" Style="{StaticResource Quiet}" Content="Copy to dataset, then delete frames" Margin="0,0,8,6" ToolTip="When you are done reviewing: keeps what it taught, frees the space (asks first)"/>
            </WrapPanel>
          </StackPanel>
        </Border>
        <Border Style="{StaticResource Card}" Margin="0,14,0,0">
          <StackPanel>
            <TextBlock Style="{StaticResource Label}" Text="WHAT THE NEXT RECORDING SHOULD COVER"/>
            <TextBlock x:Name="GuideText" Style="{StaticResource Dim}" Margin="0,4,0,0" Text="Working it out..."/>
          </StackPanel>
        </Border>
        <Border Style="{StaticResource Card}" Margin="0,14,0,0" BorderBrush="#D9A336">
          <StackPanel>
            <TextBlock Style="{StaticResource Label}" Text="WHAT PANTHEON NEEDS NOW"/>
            <TextBlock x:Name="TaskTitle" FontSize="17" FontWeight="SemiBold" Margin="0,4,0,0" TextWrapping="Wrap"/>
            <TextBlock x:Name="TaskHow" Style="{StaticResource Dim}" Margin="0,4,0,0"/>
            <TextBlock x:Name="TaskCount" Style="{StaticResource Dim}" FontSize="12" Margin="0,8,0,0"/>
            <TextBlock Style="{StaticResource Label}" Text="WHAT IT SEES YOU DOING" Margin="0,12,0,0"/>
            <TextBlock x:Name="Now" Margin="0,4,0,0" TextWrapping="Wrap"/>
          </StackPanel>
        </Border>
        <Border Style="{StaticResource Card}" Margin="0,14,0,0">
          <StackPanel>
            <DockPanel>
              <Button x:Name="ResetTasks" DockPanel.Dock="Right" Style="{StaticResource Quiet}" Content="Reset counts" Padding="10,2" Margin="0" FontSize="12" ToolTip="Sets every count in this list back to 0 (your recordings are not touched)"/>
              <TextBlock x:Name="TasksSince" Style="{StaticResource Label}" Text="SEEN THIS SESSION" VerticalAlignment="Center"/>
            </DockPanel>
            <StackPanel x:Name="TaskList" Margin="0,6,0,0"/>
          </StackPanel>
        </Border>
      </StackPanel>
      <StackPanel Grid.Column="2">
        <Border Style="{StaticResource Card}">
          <StackPanel>
            <TextBlock x:Name="State" FontSize="16" FontWeight="SemiBold" Text="Stopped" TextWrapping="Wrap"/>
            <Grid Margin="0,8,0,0">
              <Grid.ColumnDefinitions><ColumnDefinition Width="150"/><ColumnDefinition/></Grid.ColumnDefinitions>
              <Grid.RowDefinitions><RowDefinition/><RowDefinition/><RowDefinition/><RowDefinition/><RowDefinition/><RowDefinition/><RowDefinition/></Grid.RowDefinitions>
              <TextBlock Grid.Row="0" Style="{StaticResource Dim}" Text="Recording time"/><TextBlock Grid.Row="0" Grid.Column="1" x:Name="Elapsed" Text="-"/>
              <TextBlock Grid.Row="1" Style="{StaticResource Dim}" Text="Frames looked at"/><TextBlock Grid.Row="1" Grid.Column="1" x:Name="Looked" Text="-"/>
              <TextBlock Grid.Row="2" Style="{StaticResource Dim}" Text="Frames kept"/><TextBlock Grid.Row="2" Grid.Column="1" x:Name="Saved" Text="-" TextWrapping="Wrap"/>
              <TextBlock Grid.Row="3" Style="{StaticResource Dim}" Text="Health bar seen"/><TextBlock Grid.Row="3" Grid.Column="1" x:Name="BarSeen" Text="-"/>
              <TextBlock Grid.Row="4" Style="{StaticResource Dim}" Text="Last health bar"/><TextBlock Grid.Row="4" Grid.Column="1" x:Name="LastBar" Text="-" TextWrapping="Wrap"/>
              <TextBlock Grid.Row="5" Style="{StaticResource Dim}" Text="Enemy"/><TextBlock Grid.Row="5" Grid.Column="1" x:Name="Enemy" Text="-" TextWrapping="Wrap"/>
              <TextBlock Grid.Row="6" Style="{StaticResource Dim}" Text="Trainer folder"/><TextBlock Grid.Row="6" Grid.Column="1" x:Name="FolderSize" Text="-"/>
            </Grid>
          </StackPanel>
        </Border>
        <Grid Margin="0,14,0,0">
          <Grid.ColumnDefinitions><ColumnDefinition/><ColumnDefinition Width="10"/><ColumnDefinition/></Grid.ColumnDefinitions>
          <StackPanel Grid.Column="0">
            <TextBlock Style="{StaticResource Dim}" Text="Looks per second"/>
            <ComboBox x:Name="PerSecond" Margin="0,4,0,0" SelectedIndex="1"><ComboBoxItem Content="2"/><ComboBoxItem Content="4"/><ComboBoxItem Content="8"/></ComboBox>
          </StackPanel>
          <StackPanel Grid.Column="2">
            <TextBlock Style="{StaticResource Dim}" Text="Keep a frame with nothing useful every"/>
            <ComboBox x:Name="SaveEvery" Margin="0,4,0,0" SelectedIndex="1"><ComboBoxItem Content="5 s"/><ComboBoxItem Content="10 s"/><ComboBoxItem Content="30 s"/><ComboBoxItem Content="never"/></ComboBox>
          </StackPanel>
        </Grid>
        <StackPanel Margin="0,10,0,0">
          <TextBlock Style="{StaticResource Dim}" Text="Timed run (a score for how much was done in the time)"/>
          <ComboBox x:Name="TimedRun" Margin="0,4,0,0" SelectedIndex="0"><ComboBoxItem Content="no timer"/><ComboBoxItem Content="3 min"/><ComboBoxItem Content="5 min"/><ComboBoxItem Content="10 min"/></ComboBox>
        </StackPanel>
        <Border Style="{StaticResource Card}" Margin="0,10,0,0">
          <StackPanel>
            <TextBlock Style="{StaticResource Label}" Text="SCENARIO (OPTIONAL) - WHAT THIS RECORDING WILL BE"/>
            <TextBlock Style="{StaticResource Dim}" FontSize="11" Margin="0,2,0,6" Text="Fill in what you will do; after Stop the trainer labels what that makes certain (icons it already guesses as this status, damage numbers matching the hit) and checks its enemy name and level reading. Leave empty for a normal recording."/>
            <Grid>
              <Grid.ColumnDefinitions><ColumnDefinition Width="110"/><ColumnDefinition/></Grid.ColumnDefinitions>
              <Grid.RowDefinitions><RowDefinition/><RowDefinition/><RowDefinition/><RowDefinition/><RowDefinition/></Grid.RowDefinitions>
              <TextBlock Grid.Row="0" Style="{StaticResource Dim}" Text="Enemy" VerticalAlignment="Center"/><TextBox Grid.Row="0" Grid.Column="1" x:Name="ScEnemy" Margin="0,2" ToolTip="As the plate shows it, e.g. Lancer"/>
              <TextBlock Grid.Row="1" Style="{StaticResource Dim}" Text="Level" VerticalAlignment="Center"/><TextBox Grid.Row="1" Grid.Column="1" x:Name="ScLevel" Margin="0,2"/>
              <TextBlock Grid.Row="2" Style="{StaticResource Dim}" Text="Weapon's status" VerticalAlignment="Center"/><ComboBox Grid.Row="2" Grid.Column="1" x:Name="ScStatus" Margin="0,2"/>
              <TextBlock Grid.Row="3" Style="{StaticResource Dim}" Text="Hit on it" VerticalAlignment="Center"/><TextBox Grid.Row="3" Grid.Column="1" x:Name="ScHit" Margin="0,2" ToolTip="The normal (white) hit on this enemy, from Hephaestus, e.g. 1,437 or 1.4K"/>
              <TextBlock Grid.Row="4" Style="{StaticResource Dim}" Text="Crit multiplier" VerticalAlignment="Center"/><TextBox Grid.Row="4" Grid.Column="1" x:Name="ScCrit" Margin="0,2" ToolTip="e.g. 2.4 (empty: no crits predicted)"/>
            </Grid>
          </StackPanel>
        </Border>
        <Border x:Name="ScoreCard" Style="{StaticResource Card}" Margin="0,10,0,0" BorderBrush="#D9A336">
          <StackPanel>
            <TextBlock Style="{StaticResource Label}" Text="TIMED RUN"/>
            <TextBlock x:Name="TimerText" FontSize="22" FontWeight="SemiBold" Foreground="#D9A336" Margin="0,2,0,0" Text="-"/>
            <TextBlock x:Name="ScoreText" FontSize="15" FontWeight="SemiBold" Margin="0,2,0,0" TextWrapping="Wrap" Text="Pick a length, then press Start."/>
            <TextBlock x:Name="ScoreDetail" Style="{StaticResource Dim}" FontFamily="Consolas" FontSize="11" Margin="0,6,0,0"/>
            <TextBlock x:Name="BestText" Style="{StaticResource Dim}" FontSize="12" Margin="0,6,0,0"/>
          </StackPanel>
        </Border>
        <TextBlock Style="{StaticResource Dim}" Margin="0,6,0,0" FontSize="12" Text="Frames are kept when they show something to learn from that changed (a plate, statuses, the armour icon, a death, outlined enemies, damage numbers, a menu); near-duplicates and empty frames are skipped. Saving stops at 3,000 frames per recording or 5 GB in all (it keeps reading)."/>
        <WrapPanel Margin="0,14,0,0">
          <Button x:Name="OpenFolder" Style="{StaticResource Quiet}" Content="Open trainer folder" Margin="0,0,8,8" ToolTip="Opens the folder with the recordings and your answers in Explorer"/>
          <Button x:Name="DeleteAll" Style="{StaticResource Quiet}" Content="Delete all recordings" Margin="0,0,8,8" ToolTip="Deletes every recording (asks first); cannot be undone"/>
        </WrapPanel>
        <TextBlock Style="{StaticResource Dim}" Margin="0,8,0,0" FontSize="12" x:Name="Footer"/>
      </StackPanel>
    </Grid>
  </StackPanel>
  </ScrollViewer>
  </TabItem>
  <TabItem x:Name="ReviewTab" Header="  Review icons  ">
    <DockPanel Margin="22,12,22,18">
      <StackPanel DockPanel.Dock="Top">
        <TextBlock Text="STATUS ICONS THE TRAINER CAUGHT" FontSize="20" FontWeight="SemiBold" Foreground="#D9A336"/>
        <TextBlock Style="{StaticResource Dim}" Margin="0,4,0,0" Text="Keyboard: a number picks that choice, Space accepts the trainer's guess, Enter opens the menu; each answer moves to the next row. Each picture is a shape cut from an enemy's plate, with what the trainer thinks it is. Where it is wrong, pick the right status in the list; pick 'Not a status' for anything else (letters, numbers, other marks), 'Unsure' to leave it out. Answers are saved at once and used from the next recording."/>
        <WrapPanel Margin="0,12,0,0">
          <TextBlock Style="{StaticResource Dim}" Text="Show" VerticalAlignment="Center" Margin="0,0,8,8"/>
          <ComboBox x:Name="ReviewFilter" Width="240" Margin="0,0,12,8"/>
          <Button x:Name="ConfirmShown" Style="{StaticResource Quiet}" Content="Accept all shown guesses" Margin="0,0,8,8" ToolTip="Saves the trainer's guess as right for every icon shown that you have not answered (asks first)"/>
          <Button x:Name="ManageIcons" Style="{StaticResource Quiet}" Content="Manage categories..." Margin="0,0,8,8" ToolTip="Rename, merge or delete status categories (every answer follows)"/>
          <Button x:Name="ReloadGlyphs" Style="{StaticResource Quiet}" Content="Save and continue" Margin="0,0,8,8" ToolTip="Your answers are saved as you pick them; this updates the score and shows the next batch"/>
        </WrapPanel>
        <TextBlock x:Name="ReviewCount" Style="{StaticResource Dim}" Margin="0,4,0,0"/>
        <TextBlock x:Name="ReviewKeys" Foreground="#D9A336" FontSize="12" TextWrapping="Wrap" Margin="0,4,0,0"/>
        <TextBlock x:Name="ReviewScore" Foreground="#7FC97F" TextWrapping="Wrap" Margin="0,4,0,8"/>
      </StackPanel>
      <DockPanel DockPanel.Dock="Right" Width="380" Margin="12,0,0,0">
        <TextBlock DockPanel.Dock="Top" Style="{StaticResource Label}" Text="THE SELECTED ICON" Margin="0,0,0,4"/>
        <WrapPanel DockPanel.Dock="Top" Margin="0,0,0,4">
          <Button x:Name="GlyphFit" Style="{StaticResource Quiet}" Content="Fit" Margin="0,0,8,0" Padding="10,3" ToolTip="Back to the whole picture"/>
          <TextBlock x:Name="GlyphZoomText" Style="{StaticResource Dim}" VerticalAlignment="Center" FontSize="11" Text="Wheel: zoom   right-drag: pan"/>
        </WrapPanel>
        <TextBlock DockPanel.Dock="Bottom" x:Name="GlyphInfo" Style="{StaticResource Dim}" FontSize="11" TextWrapping="Wrap" Margin="0,6,0,0"/>
        <Border Background="#0E0C16" CornerRadius="4">
          <ScrollViewer x:Name="GlyphScroll" HorizontalScrollBarVisibility="Auto" VerticalScrollBarVisibility="Auto" Background="#0E0C16">
            <Grid x:Name="GlyphZoomHost" HorizontalAlignment="Left" VerticalAlignment="Top">
              <Grid.LayoutTransform><ScaleTransform x:Name="GlyphZoom" ScaleX="1" ScaleY="1"/></Grid.LayoutTransform>
              <Image x:Name="GlyphBig" Stretch="Fill" RenderOptions.BitmapScalingMode="NearestNeighbor" HorizontalAlignment="Left" VerticalAlignment="Top"/>
            </Grid>
          </ScrollViewer>
        </Border>
      </DockPanel>
      <ListBox x:Name="GlyphList" MinHeight="150" Background="#1C1930" BorderBrush="#3A3456" Foreground="#E8E2D0"
               VirtualizingStackPanel.IsVirtualizing="True" VirtualizingStackPanel.VirtualizationMode="Recycling" ScrollViewer.CanContentScroll="True" HorizontalContentAlignment="Stretch">
        <ListBox.ItemTemplate>
          <DataTemplate>
            <Grid Margin="2,3,2,3">
              <Grid.ColumnDefinitions><ColumnDefinition Width="66"/><ColumnDefinition MinWidth="150"/><ColumnDefinition Width="170"/><ColumnDefinition Width="Auto"/></Grid.ColumnDefinitions>
              <Border Background="#0E0C16" Width="58" Height="58" CornerRadius="4"><Image Source="{Binding Picture}" Width="54" Height="54" Stretch="Uniform" RenderOptions.BitmapScalingMode="NearestNeighbor"/></Border>
              <StackPanel Grid.Column="1" VerticalAlignment="Center" Margin="10,0,0,0">
                <TextBlock Text="{Binding GuessText}" FontWeight="SemiBold" Foreground="#E8E2D0"/>
                <TextBlock Text="{Binding Detail}" Foreground="#9C96A8" FontSize="11" TextWrapping="Wrap"/>
              </StackPanel>
              <Button Grid.Column="2" Tag="pick-icons" Content="{Binding ChosenText}" ContentStringFormat="{}{0}  &#x25BE;" VerticalAlignment="Center" Style="{StaticResource Pick}"/>
              <TextBlock Grid.Column="3" Text="{Binding State}" Foreground="#7FC97F" VerticalAlignment="Center" Margin="12,0,0,0"/>
            </Grid>
          </DataTemplate>
        </ListBox.ItemTemplate>
      </ListBox>
    </DockPanel>
  </TabItem>
  <TabItem x:Name="ScreensTab" Header="  Screens  ">
    <DockPanel Margin="22,12,22,18">
      <StackPanel DockPanel.Dock="Top">
        <TextBlock Text="WHICH SCREEN IS THIS?" FontSize="20" FontWeight="SemiBold" Foreground="#D9A336"/>
        <TextBlock Style="{StaticResource Dim}" Margin="0,4,0,0" Text="Keyboard: a number picks that choice, Space accepts the guess, Enter opens the menu; each answer moves on. A run of the same screen shows once and one answer labels it all. Teaches Pantheon's context watcher, which will tell which screen the game shows (a mission, the Arsenal, Helminth, rewards...) so the right reader starts by itself. While recording, the trainer keeps a small picture of each new screen; pick what each one is. Most answers are one click: the list starts with the trainer's guess. Visit the Arsenal, mods, Helminth, a riven, relic rewards and mission results while recording to give it examples."/>
        <WrapPanel Margin="0,12,0,0">
          <TextBlock Style="{StaticResource Dim}" Text="Show" VerticalAlignment="Center" Margin="0,0,8,8"/>
          <ComboBox x:Name="ScreenFilter" Width="200" Margin="0,0,12,8"/>
          <Button x:Name="ScreensRight" Style="{StaticResource Quiet}" Content="Accept all shown guesses" Margin="0,0,8,8" ToolTip="Saves the trainer's guess as right for every screen shown that you have not labelled (asks first)"/>
          <Button x:Name="ManageScreens" Style="{StaticResource Quiet}" Content="Manage categories..." Margin="0,0,8,8" ToolTip="Rename, merge or delete screen categories (every label follows)"/>
          <Button x:Name="ScreensRefresh" Style="{StaticResource Quiet}" Content="Save and continue" Margin="0,0,8,8" ToolTip="Your labels are saved as you pick them; this updates the score and shows the next batch"/>
        </WrapPanel>
        <TextBlock x:Name="ScreenCount" Style="{StaticResource Dim}" Margin="0,4,0,0"/>
        <TextBlock x:Name="ScreenKeys" Foreground="#D9A336" FontSize="12" TextWrapping="Wrap" Margin="0,4,0,0"/>
        <TextBlock x:Name="ScreenScore" Foreground="#7FC97F" TextWrapping="Wrap" Margin="0,4,0,8"/>
      </StackPanel>
      <ListBox x:Name="ScreenList" MinHeight="150" Background="#1C1930" BorderBrush="#3A3456" Foreground="#E8E2D0"
               VirtualizingStackPanel.IsVirtualizing="True" VirtualizingStackPanel.VirtualizationMode="Recycling" ScrollViewer.CanContentScroll="True" HorizontalContentAlignment="Stretch">
        <ListBox.ItemTemplate>
          <DataTemplate>
            <Grid Margin="2,4,2,4">
              <Grid.ColumnDefinitions><ColumnDefinition Width="300"/><ColumnDefinition Width="250"/><ColumnDefinition Width="190"/><ColumnDefinition/></Grid.ColumnDefinitions>
              <Border Background="#0E0C16" Width="292" Height="124" CornerRadius="4"><Image Source="{Binding Picture}" Stretch="Uniform"/></Border>
              <StackPanel Grid.Column="1" VerticalAlignment="Center" Margin="10,0,0,0">
                <TextBlock Text="{Binding GuessText}" FontWeight="SemiBold" Foreground="#E8E2D0" TextWrapping="Wrap"/>
                <TextBlock Text="{Binding Detail}" Foreground="#9C96A8" FontSize="11" TextWrapping="Wrap"/>
              </StackPanel>
              <Button Grid.Column="2" Tag="pick-screens" Content="{Binding ChosenText}" ContentStringFormat="{}{0}  &#x25BE;" VerticalAlignment="Center" Style="{StaticResource Pick}"/>
              <TextBlock Grid.Column="3" Text="{Binding State}" Foreground="#7FC97F" VerticalAlignment="Center" Margin="12,0,0,0" TextWrapping="Wrap"/>
            </Grid>
          </DataTemplate>
        </ListBox.ItemTemplate>
      </ListBox>
    </DockPanel>
  </TabItem>
  <TabItem x:Name="CleanTab" Header="  Export  ">
    <ScrollViewer VerticalScrollBarVisibility="Auto" HorizontalScrollBarVisibility="Disabled">
    <StackPanel Margin="22,12,22,18">
      <TextBlock Text="EXPORT RECORDINGS" FontSize="20" FontWeight="SemiBold" Foreground="#D9A336"/>
      <TextBlock Style="{StaticResource Dim}" Margin="0,4,0,0" Text="Moves what a recording taught into the trainer's dataset, so its frames can be deleted: every icon and damage number it caught as a small picture with your answer, about 10 whole frames picked for variety (for readers not built yet), and the logs. The review tabs keep working after the frames are gone; exporting again picks up answers given later."/>
      <TextBlock x:Name="ExpiryText" Style="{StaticResource Dim}" Margin="0,6,0,0"/>
      <Border Style="{StaticResource Card}" Margin="0,12,0,0">
        <StackPanel>
          <TextBlock x:Name="ExportSummary" FontSize="15" FontWeight="SemiBold" TextWrapping="Wrap"/>
          <TextBlock x:Name="ExportProof" Foreground="#7FC97F" TextWrapping="Wrap" Margin="0,4,0,0"/>
        </StackPanel>
      </Border>
      <TextBlock Style="{StaticResource Label}" Text="RECORDINGS" Margin="0,14,0,4"/>
      <ListBox x:Name="ExportList" Height="230" DisplayMemberPath="Label" FontFamily="Consolas" FontSize="12" Background="#1C1930" BorderBrush="#3A3456" Foreground="#E8E2D0"/>
      <WrapPanel Margin="0,10,0,0">
        <Button x:Name="ExportOne" Style="{StaticResource Quiet}" Content="Copy to dataset (keep frames)" Margin="0,0,8,8" ToolTip="Copies the picked recording's answers, pictures and 10 whole frames into the dataset; its frames stay"/>
        <Button x:Name="ExportFree" Style="{StaticResource Quiet}" Content="Copy to dataset, then delete frames" Margin="0,0,8,8" ToolTip="Copies the picked recording into the dataset, then deletes its frames to free space (asks first)"/>
        <Button x:Name="ExportAllFree" Style="{StaticResource Quiet}" Content="Copy all, then delete all frames" Margin="0,0,8,8" ToolTip="Does the same for every recording that still has frames (asks first)"/>
      </WrapPanel>
      <ProgressBar x:Name="ExportBar" Height="8" Margin="0,6,0,0" Minimum="0" Maximum="1" Background="#24203A" Foreground="#D9A336" BorderThickness="0"/>
      <TextBlock x:Name="ExportText" Margin="0,10,0,0" FontSize="14" TextWrapping="Wrap"/>
    </StackPanel>
    </ScrollViewer>
  </TabItem>
  <TabItem x:Name="AuditTab" Header="  OCR audit  ">
    <DockPanel Margin="22,12,22,18">
      <StackPanel DockPanel.Dock="Top">
        <TextBlock Text="OCR AUDIT" FontSize="20" FontWeight="SemiBold" Foreground="#D9A336"/>
        <TextBlock Style="{StaticResource Dim}" Margin="0,4,0,0" Text="Every picture with readable text: damage numbers (on any screen) and the text of menus and other screens (Scan this recording for text). Each box the trainer read is numbered: damage numbers green counted, blue the same hit again, orange left out or not read, grey not sampled; text gold. For each box say what it is and what it says, and say which screen the picture is. Drag on the picture to add a box the trainer missed. Your answers score the reading; the DPS from them is on the DPS tab."/>
        <WrapPanel Margin="0,12,0,0">
          <TextBlock Style="{StaticResource Dim}" Text="Recording" VerticalAlignment="Center" Margin="0,0,8,8"/>
          <ComboBox x:Name="AuditRec" Width="340" DisplayMemberPath="Label" Margin="0,0,12,8"/>
          <TextBlock Style="{StaticResource Dim}" Text="Pictures" VerticalAlignment="Center" Margin="0,0,8,8"/>
          <ComboBox x:Name="AuditKind" Width="200" Margin="0,0,12,8"/>
          <TextBlock Style="{StaticResource Dim}" Text="Show" VerticalAlignment="Center" Margin="0,0,8,8"/>
          <ComboBox x:Name="AuditFilter" Width="250" Margin="0,0,12,8"/>
          <CheckBox x:Name="AuditHideRepeats" Content="Hide repeats" IsChecked="True" Foreground="#9C96A8" VerticalAlignment="Center" Margin="0,0,12,8" ToolTip="The same floating hit seen again (blue boxes) is shown once: repeats are hidden, and pictures holding only repeats too"/>
          <Button x:Name="ManageKinds" Style="{StaticResource Quiet}" Content="Manage categories..." Margin="0,0,8,8" ToolTip="Rename, merge or delete the Is it and Kind categories of numbers and text (every answer follows)"/>
          <Button x:Name="AuditFind" Style="{StaticResource Quiet}" Content="Scan this recording for damage numbers" Margin="0,0,8,8" ToolTip="Reads the saved frames again and finds damage numbers (only in-mission frames); replaces earlier pictures"/>
          <Button x:Name="AuditScanText" Style="{StaticResource Quiet}" Content="Scan this recording for text" Margin="0,0,8,8" ToolTip="Reads every whole frame (or, once exported, the kept frames) with Windows OCR; each frame whose text changed becomes a text picture"/>
        </WrapPanel>
        <ProgressBar x:Name="AuditBar" Height="6" Margin="0,2,0,0" Minimum="0" Maximum="1" Background="#24203A" Foreground="#D9A336" BorderThickness="0"/>
        <DockPanel Margin="0,6,0,8">
          <Button x:Name="AuditRescore" DockPanel.Dock="Right" Style="{StaticResource Quiet}" Content="Recalculate reading score" Margin="8,0,0,0" VerticalAlignment="Top" ToolTip="Scores the reading again with all your answers so far"/>
          <TextBlock x:Name="AuditScore" Foreground="#7FC97F" TextWrapping="Wrap"/>
        </DockPanel>
        <Expander x:Name="AuditQualityCard" IsExpanded="False" Margin="0,0,0,8" Foreground="#E8E2D0" Background="#1C1930" BorderBrush="#3A3456" BorderThickness="1" Padding="10,4">
          <Expander.Header><TextBlock Text="OCR measurements: finding text, reading it (character errors by role, screen, background), snapping to known words, screen layouts" Foreground="#E8E2D0"/></Expander.Header>
          <TextBlock x:Name="AuditQuality" Style="{StaticResource Dim}" FontFamily="Consolas" FontSize="12" TextWrapping="Wrap" Margin="0,4,0,2"/>
        </Expander>
      </StackPanel>
      <!-- Pictures on the left, the picture in the middle, its boxes and the controls on the right (owner). -->
      <Grid>
        <Grid.ColumnDefinitions><ColumnDefinition Width="190"/><ColumnDefinition Width="10"/><ColumnDefinition Width="*" MinWidth="220"/><ColumnDefinition Width="10"/><ColumnDefinition Width="420"/></Grid.ColumnDefinitions>
        <ListBox x:Name="AuditSamples" MinHeight="150" DisplayMemberPath="Label" Background="#1C1930" BorderBrush="#3A3456" Foreground="#E8E2D0" FontSize="12"
                 VirtualizingStackPanel.IsVirtualizing="True" VirtualizingStackPanel.VirtualizationMode="Recycling"/>
        <DockPanel Grid.Column="2">
          <TextBlock DockPanel.Dock="Bottom" Style="{StaticResource Dim}" FontSize="11" Margin="0,4,0,0" Text="Keyboard: Tab moves through the boxes, Enter saves and opens the next picture, Delete deletes the selected boxes. Drag on the picture to add a box the trainer missed. Click a box to pick its row; Ctrl+click adds boxes to the selection, Shift+drag selects every box inside; an answer picked on a selected row goes to all selected rows. Mouse wheel zooms, right-drag pans. Redraw: select a row, press Redraw selected box, drag the new box."/>
          <TextBlock DockPanel.Dock="Bottom" x:Name="AuditSampleInfo" Style="{StaticResource Dim}" Margin="0,6,0,0" FontSize="12" TextWrapping="Wrap"/>
          <WrapPanel DockPanel.Dock="Top" Margin="0,0,0,6">
            <TextBlock Style="{StaticResource Dim}" Text="This screen is" VerticalAlignment="Center" Margin="0,0,8,0"/>
            <Button x:Name="AuditScreen" Tag="pick-sampleScreen" Content="Choose..." ContentStringFormat="{}{0}  &#x25BE;" MinWidth="200" Margin="0,0,16,0" Style="{StaticResource Pick}" ToolTip="Which screen or menu this picture is (the trainer's guess first): matches the text read to the kind of screen"/>
            <Button x:Name="AuditFit" Style="{StaticResource Quiet}" Content="Fit" Margin="0,0,8,0" Padding="10,3" ToolTip="Back to the whole picture"/>
            <TextBlock x:Name="AuditZoomText" Style="{StaticResource Dim}" VerticalAlignment="Center" FontSize="11" Text="Wheel: zoom   right-drag: pan"/>
          </WrapPanel>
          <Border Background="#0E0C16" CornerRadius="4">
            <ScrollViewer x:Name="AuditScroll" HorizontalScrollBarVisibility="Auto" VerticalScrollBarVisibility="Auto" Background="#0E0C16">
              <Grid x:Name="AuditZoomHost" HorizontalAlignment="Left" VerticalAlignment="Top">
                <Grid.LayoutTransform><ScaleTransform x:Name="AuditZoom" ScaleX="1" ScaleY="1"/></Grid.LayoutTransform>
                <Image x:Name="AuditPicture" Stretch="Fill" RenderOptions.BitmapScalingMode="NearestNeighbor" HorizontalAlignment="Left" VerticalAlignment="Top" Cursor="Cross"/>
                <Canvas x:Name="AuditCanvas" IsHitTestVisible="False" HorizontalAlignment="Left" VerticalAlignment="Top">
                  <Rectangle x:Name="AuditBand" Stroke="#C080FF" StrokeThickness="2" StrokeDashArray="3 2" Visibility="Collapsed"/>
                </Canvas>
              </Grid>
            </ScrollViewer>
          </Border>
        </DockPanel>
        <DockPanel Grid.Column="4">
          <TextBlock DockPanel.Dock="Bottom" x:Name="AuditSaved" Foreground="#7FC97F" TextWrapping="Wrap"/>
          <WrapPanel DockPanel.Dock="Bottom" Margin="0,8,0,0">
            <Button x:Name="AuditSave" Style="{StaticResource Quiet}" Content="Save and next picture" Margin="0,0,8,6" ToolTip="Saves your answers for every box in this picture and opens the next one"/>
            <ToggleButton x:Name="AuditRedraw" Content="Redraw selected box" Margin="0,0,8,6" Padding="12,6" Background="#24203A" Foreground="#E8E2D0" BorderBrush="#3A3456" ToolTip="Press, then drag on the picture: the selected row gets the new box"/>
            <Button x:Name="AuditRemove" Style="{StaticResource Quiet}" Content="Delete selected box" Margin="0,0,8,6" ToolTip="A box you drew is deleted; a trainer's box is marked Not damage"/>
            <Button x:Name="AuditNoDamage" Style="{StaticResource Quiet}" Content="All noise (save, next)" Margin="0,0,8,6" ToolTip="Marks every box in this picture Noise (not text), saves and opens the next picture"/>
            <Button x:Name="AuditReset" Style="{StaticResource Quiet}" Content="Undo my changes here" Margin="0,0,8,6" ToolTip="Shows the trainer's reading for this picture again (saved answers change only when you save)"/>
            <Button x:Name="AuditOpenFrame" Style="{StaticResource Quiet}" Content="Open full screenshot" Margin="0,0,8,6" ToolTip="Opens the whole saved frame this picture came from (when it was kept)"/>
            <Button x:Name="AuditDrop" Style="{StaticResource Quiet}" Content="Drop this picture..." Margin="0,0,8,6" ToolTip="Leaves this picture out of the dataset, scores and learning (pick a reason); shown again under Dropped pictures, where it can be restored"/>
          </WrapPanel>
          <TextBlock DockPanel.Dock="Top" Style="{StaticResource Label}" Text="BOXES: WHAT THE TRAINER READ, THEN YOUR ANSWER" Margin="0,0,0,4"/>
          <ListBox x:Name="AuditItems" MinHeight="120" SelectionMode="Extended" Background="#1C1930" BorderBrush="#3A3456" Foreground="#E8E2D0" HorizontalContentAlignment="Stretch" ScrollViewer.HorizontalScrollBarVisibility="Disabled">
            <ListBox.ItemTemplate>
              <DataTemplate>
                <Grid Margin="0,3,0,6">
                  <Grid.ColumnDefinitions><ColumnDefinition Width="30"/><ColumnDefinition Width="92"/><ColumnDefinition/></Grid.ColumnDefinitions>
                  <Grid.RowDefinitions><RowDefinition/><RowDefinition/></Grid.RowDefinitions>
                  <Border Background="{Binding Swatch}" CornerRadius="3" Width="26" Height="20" VerticalAlignment="Center"><TextBlock Text="{Binding Index}" Foreground="#14121F" FontWeight="Bold" FontSize="12" HorizontalAlignment="Center" VerticalAlignment="Center"/></Border>
                  <Border Grid.Column="1" Background="#0E0C16" Height="34" Margin="4,0,4,0" CornerRadius="3"><Image Source="{Binding Picture}" Stretch="Uniform" RenderOptions.BitmapScalingMode="NearestNeighbor"/></Border>
                  <TextBlock Grid.Column="2" Text="{Binding Reading}" Foreground="#9C96A8" FontSize="11" TextWrapping="Wrap" VerticalAlignment="Center" Margin="2,0,0,0"/>
                  <Grid Grid.Row="1" Grid.ColumnSpan="3" Margin="30,4,0,0">
                    <Grid.ColumnDefinitions><ColumnDefinition Width="118"/><ColumnDefinition Width="118"/><ColumnDefinition/></Grid.ColumnDefinitions>
                    <Grid.RowDefinitions><RowDefinition/><RowDefinition/></Grid.RowDefinitions>
                    <Button Tag="{Binding AreaTag}" Content="{Binding Area}" ContentStringFormat="{}{0}  &#x25BE;" VerticalAlignment="Center" FontSize="12" Margin="0,0,4,0" Style="{StaticResource Pick}" ToolTip="What the box is: a damage number, UI text, an icon or graphic, or noise"/>
                    <Button Grid.Column="1" Tag="{Binding KindTag}" Visibility="{Binding KindVisibility}" Content="{Binding Kind}" ContentStringFormat="{}{0}  &#x25BE;" VerticalAlignment="Center" FontSize="12" Margin="0,0,4,0" Style="{StaticResource Pick}" ToolTip="A hit's colour and crit tier; for UI text its role (label, stat value, name...)"/>
                    <Button Grid.Column="2" Tag="pick-numberStatuses" Visibility="{Binding StatusVisibility}" Content="{Binding StatusText}" ContentStringFormat="{}{0}  &#x25BE;" VerticalAlignment="Center" FontSize="11" Style="{StaticResource Pick}" ToolTip="Which statuses this hit carried (tick one or more; a status icon after the number)"/>
                    <DockPanel Grid.Row="1" Grid.ColumnSpan="3" Margin="0,4,0,0">
                      <TextBlock DockPanel.Dock="Left" Text="Says" Foreground="#9C96A8" FontSize="11" VerticalAlignment="Center" Margin="0,0,6,0"/>
                      <TextBox Text="{Binding ValueText, Mode=TwoWay, UpdateSourceTrigger=PropertyChanged}" VerticalAlignment="Center" FontSize="12" ToolTip="What it says, as shown: 430, 1,437 or 1.3K for a number; the words for text (blank: cannot tell)"/>
                    </DockPanel>
                  </Grid>
                </Grid>
              </DataTemplate>
            </ListBox.ItemTemplate>
          </ListBox>
        </DockPanel>
      </Grid>
    </DockPanel>
  </TabItem>
  <TabItem x:Name="ReadersTab" Header="  Readers  ">
    <DockPanel Margin="22,12,22,18">
      <StackPanel DockPanel.Dock="Top">
        <TextBlock Text="READERS" FontSize="20" FontWeight="SemiBold" Foreground="#D9A336"/>
        <TextBlock Style="{StaticResource Dim}" Margin="0,4,0,0" Text="The readers Pantheon will use, each measured on its gold set: screenshots you labelled for their fields, never learned from. H1 Invigoration: in Helminth > Invigoration select each of the week's frames in turn (one screenshot each; the game shows the selected frame's two buffs), while recording or as screenshots at any resolution and UI scale. Add them here; the reader fills in the offer shown (row 1) - check it and save it as right. Other rows are optional (the week's other frames). Your screenshots of one week together give the whole week."/>
        <WrapPanel Margin="0,12,0,0">
          <TextBlock Style="{StaticResource Dim}" Text="Reader" VerticalAlignment="Center" Margin="0,0,8,8"/>
          <ComboBox x:Name="ReaderPick" Width="240" Margin="0,0,12,8"/>
          <Button x:Name="ReaderAddFiles" Style="{StaticResource Quiet}" Content="Add screenshots..." Margin="0,0,8,8" ToolTip="Copies screenshots (PNG or JPG, any resolution) into this reader's gold set"/>
          <Button x:Name="ReaderAddRec" Style="{StaticResource Quiet}" Content="Add from recordings" Margin="0,0,8,8" ToolTip="Adds the whole frames of your recordings whose screen is labelled or guessed as this reader's screen"/>
          <Button x:Name="ReaderMeasure" Style="{StaticResource Quiet}" Content="Measure on the gold set" Margin="0,0,8,8" ToolTip="Reads every labelled screenshot again and compares each field with your answer"/>
        </WrapPanel>
        <TextBlock x:Name="ReaderScore" Foreground="#7FC97F" TextWrapping="Wrap" Margin="0,4,0,8"/>
      </StackPanel>
      <Grid>
        <Grid.ColumnDefinitions><ColumnDefinition Width="230"/><ColumnDefinition Width="10"/><ColumnDefinition Width="*" MinWidth="220"/><ColumnDefinition Width="10"/><ColumnDefinition Width="330"/></Grid.ColumnDefinitions>
        <ListBox x:Name="ReaderShots" DisplayMemberPath="Label" Background="#1C1930" BorderBrush="#3A3456" Foreground="#E8E2D0" FontSize="12"/>
        <DockPanel Grid.Column="2">
          <WrapPanel DockPanel.Dock="Top" Margin="0,0,0,6">
            <Button x:Name="ReaderFit" Style="{StaticResource Quiet}" Content="Fit" Margin="0,0,8,0" Padding="10,3"/>
            <TextBlock x:Name="ReaderZoomText" Style="{StaticResource Dim}" VerticalAlignment="Center" FontSize="11" Text="Wheel: zoom   right-drag: pan"/>
          </WrapPanel>
          <TextBlock DockPanel.Dock="Bottom" x:Name="ReaderReading" Style="{StaticResource Dim}" FontSize="12" TextWrapping="Wrap" Margin="0,6,0,0"/>
          <Border Background="#0E0C16" CornerRadius="4">
            <ScrollViewer x:Name="ReaderScroll" HorizontalScrollBarVisibility="Auto" VerticalScrollBarVisibility="Auto" Background="#0E0C16">
              <Grid x:Name="ReaderZoomHost" HorizontalAlignment="Left" VerticalAlignment="Top">
                <Grid.LayoutTransform><ScaleTransform x:Name="ReaderZoom" ScaleX="1" ScaleY="1"/></Grid.LayoutTransform>
                <Image x:Name="ReaderPicture" Stretch="Fill" RenderOptions.BitmapScalingMode="HighQuality" HorizontalAlignment="Left" VerticalAlignment="Top"/>
              </Grid>
            </ScrollViewer>
          </Border>
        </DockPanel>
        <DockPanel Grid.Column="4">
          <TextBlock DockPanel.Dock="Bottom" x:Name="ReaderSaved" Foreground="#7FC97F" TextWrapping="Wrap" Margin="0,6,0,0"/>
          <WrapPanel DockPanel.Dock="Bottom" Margin="0,8,0,0">
            <Button x:Name="ReaderSave" Style="{StaticResource Quiet}" Content="Save as right (gold)" Margin="0,0,8,6" ToolTip="Saves these offers as this screenshot's answer and opens the next one"/>
            <Button x:Name="ReaderNotScreen" Style="{StaticResource Quiet}" Content="Not this screen" Margin="0,0,8,6" ToolTip="This screenshot is not an Invigoration screen: kept out of the measurement"/>
            <Button x:Name="ReaderRemove" Style="{StaticResource Quiet}" Content="Remove from the gold set" Margin="0,0,8,6" ToolTip="Deletes the copy of this screenshot from the gold set"/>
          </WrapPanel>
          <TextBlock DockPanel.Dock="Top" x:Name="ReaderAnswerLabel" Style="{StaticResource Label}" Text="OFFERS (FRAME, OFFENCE, UTILITY)" Margin="0,0,0,6" TextWrapping="Wrap"/>
          <Grid>
          <TextBox x:Name="ReaderAnswer" Visibility="Collapsed" AcceptsReturn="True" TextWrapping="NoWrap" VerticalScrollBarVisibility="Auto" HorizontalScrollBarVisibility="Auto" Background="#1C1930" Foreground="#E8E2D0" BorderBrush="#3A3456" FontSize="12" FontFamily="Consolas" ToolTip="H4: one reward per line, left to right. H5: the weapon on the first line, then each stat as: label | number as on the card (x1.32 is 1.32)"/>
          <ScrollViewer x:Name="ReaderOffers" VerticalScrollBarVisibility="Auto">
            <StackPanel>
              <Grid Margin="0,0,0,8"><Grid.ColumnDefinitions><ColumnDefinition Width="20"/><ColumnDefinition/></Grid.ColumnDefinitions>
                <TextBlock Text="1" Foreground="#D9A336" FontWeight="Bold" VerticalAlignment="Top" Margin="0,4,0,0"/>
                <StackPanel Grid.Column="1">
                  <ComboBox x:Name="ReaderF1" IsEditable="True" IsTextSearchEnabled="True" Margin="0,0,0,3" ToolTip="The Warframe of this offer (type to search; blank: no offer)"/>
                  <ComboBox x:Name="ReaderO1" Margin="0,0,0,3" ToolTip="Its offence buff"/>
                  <ComboBox x:Name="ReaderU1" ToolTip="Its utility buff"/>
                </StackPanel>
              </Grid>
              <Grid Margin="0,0,0,8"><Grid.ColumnDefinitions><ColumnDefinition Width="20"/><ColumnDefinition/></Grid.ColumnDefinitions>
                <TextBlock Text="2" Foreground="#D9A336" FontWeight="Bold" VerticalAlignment="Top" Margin="0,4,0,0"/>
                <StackPanel Grid.Column="1">
                  <ComboBox x:Name="ReaderF2" IsEditable="True" IsTextSearchEnabled="True" Margin="0,0,0,3" ToolTip="The Warframe of this offer (type to search; blank: no offer)"/>
                  <ComboBox x:Name="ReaderO2" Margin="0,0,0,3" ToolTip="Its offence buff"/>
                  <ComboBox x:Name="ReaderU2" ToolTip="Its utility buff"/>
                </StackPanel>
              </Grid>
              <Grid Margin="0,0,0,8"><Grid.ColumnDefinitions><ColumnDefinition Width="20"/><ColumnDefinition/></Grid.ColumnDefinitions>
                <TextBlock Text="3" Foreground="#D9A336" FontWeight="Bold" VerticalAlignment="Top" Margin="0,4,0,0"/>
                <StackPanel Grid.Column="1">
                  <ComboBox x:Name="ReaderF3" IsEditable="True" IsTextSearchEnabled="True" Margin="0,0,0,3" ToolTip="The Warframe of this offer (type to search; blank: no offer)"/>
                  <ComboBox x:Name="ReaderO3" Margin="0,0,0,3" ToolTip="Its offence buff"/>
                  <ComboBox x:Name="ReaderU3" ToolTip="Its utility buff"/>
                </StackPanel>
              </Grid>
              <Grid Margin="0,0,0,8"><Grid.ColumnDefinitions><ColumnDefinition Width="20"/><ColumnDefinition/></Grid.ColumnDefinitions>
                <TextBlock Text="4" Foreground="#D9A336" FontWeight="Bold" VerticalAlignment="Top" Margin="0,4,0,0"/>
                <StackPanel Grid.Column="1">
                  <ComboBox x:Name="ReaderF4" IsEditable="True" IsTextSearchEnabled="True" Margin="0,0,0,3" ToolTip="The Warframe of this offer (type to search; blank: no offer)"/>
                  <ComboBox x:Name="ReaderO4" Margin="0,0,0,3" ToolTip="Its offence buff"/>
                  <ComboBox x:Name="ReaderU4" ToolTip="Its utility buff"/>
                </StackPanel>
              </Grid>
            </StackPanel>
          </ScrollViewer>
          </Grid>
        </DockPanel>
      </Grid>
    </DockPanel>
  </TabItem>
  <TabItem x:Name="DpsTab" Header="  DPS  ">
    <ScrollViewer VerticalScrollBarVisibility="Auto" HorizontalScrollBarVisibility="Disabled">
    <StackPanel Margin="22,12,22,18">
      <TextBlock Text="DPS FROM DAMAGE NUMBERS" FontSize="20" FontWeight="SemiBold" Foreground="#D9A336"/>
      <TextBlock Style="{StaticResource Dim}" Margin="0,4,0,0" Text="A recording's DPS worked out from the damage numbers read in combat (In a mission: Combat), as the trainer read them and again with your OCR audit answers. Correct the numbers on the OCR audit tab."/>
      <WrapPanel Margin="0,12,0,0">
        <TextBlock Style="{StaticResource Dim}" Text="Recording" VerticalAlignment="Center" Margin="0,0,8,8"/>
        <ComboBox x:Name="DpsRec" Width="340" DisplayMemberPath="Label" Margin="0,0,12,8"/>
      </WrapPanel>
      <Border Style="{StaticResource Card}" Margin="0,8,0,0">
        <StackPanel>
          <TextBlock x:Name="AuditDps" FontSize="16" FontWeight="SemiBold" TextWrapping="Wrap"/>
          <TextBlock x:Name="AuditDetail" Style="{StaticResource Dim}" Margin="0,6,0,0" TextWrapping="Wrap"/>
        </StackPanel>
      </Border>
    </StackPanel>
    </ScrollViewer>
  </TabItem>
  <TabItem x:Name="SnapTab" Header="  Snapshots  ">
    <DockPanel Margin="22,12,22,18">
      <StackPanel DockPanel.Dock="Top">
        <TextBlock Text="LABELLED SNAPSHOTS" FontSize="20" FontWeight="SemiBold" Foreground="#D9A336"/>
        <TextBlock Style="{StaticResource Dim}" Margin="0,4,0,0" Text="One whole screenshot of a menu, taken on purpose and labelled as it is taken. Say what the picture will show, press Watch for the key, open that screen in Warframe and press the key. While watching, the trainer asks Windows whether that key is down; the key counts only while Warframe is the window in front, the picture is of the game's own window, and nothing is sent to the game. Then check the fields: correct what was read, drag on the picture to mark anything missed."/>
        <Border Style="{StaticResource Card}" Margin="0,10,0,0">
          <StackPanel>
            <TextBlock Style="{StaticResource Label}" Text="NEXT PICTURE NEEDED"/>
            <TextBlock x:Name="SnapNeed" FontSize="15" FontWeight="SemiBold" TextWrapping="Wrap" Margin="0,2,0,0"/>
            <TextBlock x:Name="SnapCoverage" Style="{StaticResource Dim}" FontSize="12" Margin="0,4,0,0"/>
          </StackPanel>
        </Border>
        <WrapPanel Margin="0,10,0,0">
          <TextBlock Style="{StaticResource Dim}" Text="Menu" VerticalAlignment="Center" Margin="0,0,8,8"/>
          <ComboBox x:Name="SnapScreen" Width="220" Margin="0,0,12,8"/>
          <TextBlock Style="{StaticResource Dim}" Text="Layout" VerticalAlignment="Center" Margin="0,0,8,8"/>
          <ComboBox x:Name="SnapLayout" Width="230" Margin="0,0,12,8"/>
          <WrapPanel x:Name="SnapChosen"/>
          <Button x:Name="SnapUseNeed" Style="{StaticResource Quiet}" Content="Set to the needed picture" Margin="0,0,8,8" ToolTip="Fills Menu and Layout with the next picture needed"/>
        </WrapPanel>
        <WrapPanel x:Name="SnapDisplay"/>
        <WrapPanel Margin="0,2,0,0">
          <TextBlock Style="{StaticResource Dim}" Text="Key" VerticalAlignment="Center" Margin="0,0,8,8"/>
          <ComboBox x:Name="SnapKey" Width="110" Margin="0,0,12,8" ToolTip="Pick a key that does nothing in the game: the game still receives it"/>
          <ToggleButton x:Name="SnapArm" Content="Watch for the key" Margin="0,0,12,8" Padding="14,6" Background="#24203A" Foreground="#E8E2D0" BorderBrush="#3A3456" ToolTip="While this is on, pressing the key with Warframe in front takes one snapshot"/>
          <TextBlock x:Name="SnapStatus" Foreground="#7FC97F" VerticalAlignment="Center" TextWrapping="Wrap" Margin="0,0,0,8"/>
        </WrapPanel>
      </StackPanel>
      <Grid>
        <Grid.ColumnDefinitions><ColumnDefinition Width="230"/><ColumnDefinition Width="10"/><ColumnDefinition Width="*" MinWidth="220"/><ColumnDefinition Width="10"/><ColumnDefinition Width="380"/></Grid.ColumnDefinitions>
        <ListBox x:Name="SnapList" DisplayMemberPath="Label" Background="#1C1930" BorderBrush="#3A3456" Foreground="#E8E2D0" FontSize="12"/>
        <DockPanel Grid.Column="2">
          <WrapPanel DockPanel.Dock="Top" Margin="0,0,0,6">
            <Button x:Name="SnapFit" Style="{StaticResource Quiet}" Content="Fit" Margin="0,0,8,0" Padding="10,3"/>
            <TextBlock x:Name="SnapZoomText" Style="{StaticResource Dim}" VerticalAlignment="Center" FontSize="11" Text="Wheel: zoom   right-drag: pan   drag: mark a field"/>
          </WrapPanel>
          <TextBlock DockPanel.Dock="Bottom" x:Name="SnapInfo" Style="{StaticResource Dim}" FontSize="12" TextWrapping="Wrap" Margin="0,6,0,0"/>
          <Border Background="#0E0C16" CornerRadius="4">
            <ScrollViewer x:Name="SnapScroll" HorizontalScrollBarVisibility="Auto" VerticalScrollBarVisibility="Auto" Background="#0E0C16">
              <Grid x:Name="SnapZoomHost" HorizontalAlignment="Left" VerticalAlignment="Top">
                <Grid.LayoutTransform><ScaleTransform x:Name="SnapZoom" ScaleX="1" ScaleY="1"/></Grid.LayoutTransform>
                <Image x:Name="SnapPicture" Stretch="Fill" RenderOptions.BitmapScalingMode="HighQuality" HorizontalAlignment="Left" VerticalAlignment="Top" Cursor="Cross"/>
                <Canvas x:Name="SnapCanvas" IsHitTestVisible="False" HorizontalAlignment="Left" VerticalAlignment="Top">
                  <Rectangle x:Name="SnapBand" Stroke="#C080FF" StrokeThickness="1" StrokeDashArray="3 2" Visibility="Collapsed"/>
                </Canvas>
              </Grid>
            </ScrollViewer>
          </Border>
        </DockPanel>
        <DockPanel Grid.Column="4">
          <TextBlock DockPanel.Dock="Bottom" x:Name="SnapSaved" Foreground="#7FC97F" TextWrapping="Wrap"/>
          <WrapPanel DockPanel.Dock="Bottom" Margin="0,8,0,0">
            <Button x:Name="SnapDone" Style="{StaticResource Quiet}" Content="Save: this picture is done" Margin="0,0,8,6" ToolTip="Saves the fields and the label, and counts this snapshot toward its layout"/>
            <Button x:Name="SnapSave" Style="{StaticResource Quiet}" Content="Save for later" Margin="0,0,8,6" ToolTip="Saves the fields and the label without counting the snapshot as done"/>
            <ToggleButton x:Name="SnapRedraw" Content="Redraw selected field" Margin="0,0,8,6" Padding="12,6" Background="#24203A" Foreground="#E8E2D0" BorderBrush="#3A3456" ToolTip="Press, then drag on the picture: the selected field gets the new box"/>
            <Button x:Name="SnapRemoveField" Style="{StaticResource Quiet}" Content="Delete selected field" Margin="0,0,8,6" ToolTip="A field you marked is deleted; a field the reader found is marked Not text"/>
            <Button x:Name="SnapReadAgain" Style="{StaticResource Quiet}" Content="Read again" Margin="0,0,8,6" ToolTip="Reads the picture again; fields you marked or corrected are kept"/>
            <Button x:Name="SnapDelete" Style="{StaticResource Quiet}" Content="Delete snapshot..." Margin="0,0,8,6" ToolTip="Deletes this picture and its fields"/>
            <CheckBox x:Name="SnapSlim" Content="Check picture: keep only its labels and a small preview once it is done" Foreground="#E8E2D0" VerticalAlignment="Center" Margin="0,0,8,6" ToolTip="A check picture is enough to check a number or a feature. When it is marked done its full picture (several megabytes) is replaced by a small preview. It can then not be read again or used to score a changed reader. Ticked by itself when the layout already has the full pictures it wants."/>
            <Button x:Name="SnapSlimNow" Style="{StaticResource Quiet}" Content="Drop the full picture..." Margin="0,0,8,6" ToolTip="For a snapshot that is done: keeps its labels and a small preview, deletes the full picture"/>
          </WrapPanel>
          <TextBlock DockPanel.Dock="Top" Style="{StaticResource Label}" TextWrapping="Wrap" Text="FIELDS: WHAT IT IS, ITS NAME (OPTIONAL), WHAT IT SAYS. DRAG ON THE PICTURE TO MARK ONE; DRAG A FIELD'S SMALL PICTURE TO MOVE ITS BOX." Margin="0,0,0,4"/>
          <ListBox x:Name="SnapFields" MinHeight="120" Background="#1C1930" BorderBrush="#3A3456" Foreground="#E8E2D0" HorizontalContentAlignment="Stretch" ScrollViewer.HorizontalScrollBarVisibility="Disabled">
            <ListBox.Resources>
              <Style x:Key="Nudge" TargetType="RepeatButton">
                <Setter Property="Foreground" Value="#E8E2D0"/><Setter Property="Background" Value="#24203A"/>
                <Setter Property="Width" Value="24"/><Setter Property="Height" Value="22"/><Setter Property="FontWeight" Value="Bold"/>
                <Setter Property="Delay" Value="350"/><Setter Property="Interval" Value="45"/><Setter Property="Focusable" Value="False"/>
                <Setter Property="Template">
                  <Setter.Value>
                    <ControlTemplate TargetType="RepeatButton">
                      <Border x:Name="b" Background="{TemplateBinding Background}" BorderBrush="#3A3456" BorderThickness="1" CornerRadius="3"><ContentPresenter HorizontalAlignment="Center" VerticalAlignment="Center"/></Border>
                      <ControlTemplate.Triggers><Trigger Property="IsMouseOver" Value="True"><Setter TargetName="b" Property="Background" Value="#3A3456"/></Trigger><Trigger Property="IsPressed" Value="True"><Setter TargetName="b" Property="Background" Value="#4A4470"/></Trigger></ControlTemplate.Triggers>
                    </ControlTemplate>
                  </Setter.Value>
                </Setter>
              </Style>
            </ListBox.Resources>
            <ListBox.ItemTemplate>
              <DataTemplate>
                <Grid Margin="0,3,0,6">
                  <Grid.ColumnDefinitions><ColumnDefinition Width="34"/><ColumnDefinition/></Grid.ColumnDefinitions>
                  <TextBlock Text="{Binding Index}" FontWeight="Bold" Foreground="{Binding Swatch}" VerticalAlignment="Top" Margin="0,4,0,0"/>
                  <StackPanel Grid.Column="1">
                    <DockPanel>
                      <ComboBox DockPanel.Dock="Left" Width="150" ItemsSource="{Binding Kinds}" SelectedItem="{Binding Kind, Mode=TwoWay}" Margin="0,0,6,0"/>
                      <TextBox Text="{Binding Name, Mode=TwoWay, UpdateSourceTrigger=PropertyChanged}" Background="#24203A" Foreground="#E8E2D0" BorderBrush="#3A3456" CaretBrush="#E8E2D0" Padding="4,2" MinWidth="150" ToolTip="A name for this field, e.g. Removal cost (optional)"/>
                    </DockPanel>
                    <Grid HorizontalAlignment="Left" Margin="0,4,0,0">
                      <Image Tag="cut" Source="{Binding Picture}" Width="{Binding PicW}" Height="{Binding PicH}" Stretch="Fill" HorizontalAlignment="Left" VerticalAlignment="Top" Cursor="SizeAll" RenderOptions.BitmapScalingMode="HighQuality" ToolTip="This field cut from the picture, enlarged, with its box. Drag it to slide the picture under the box."/>
                      <Rectangle IsHitTestVisible="False" Stroke="{Binding Swatch}" StrokeThickness="1" SnapsToDevicePixels="True" HorizontalAlignment="Left" VerticalAlignment="Top" Margin="{Binding BoxAt}" Width="{Binding BoxW}" Height="{Binding BoxH}"/>
                    </Grid>
                    <StackPanel Orientation="Horizontal" Margin="0,4,0,0">
                      <TextBlock Text="Width" Foreground="#9C96A8" FontSize="11" VerticalAlignment="Center" Margin="0,0,6,0"/>
                      <RepeatButton Style="{StaticResource Nudge}" Tag="W-" Content="-" ToolTip="One pixel narrower (hold to repeat)"/>
                      <TextBlock Text="{Binding W}" MinWidth="38" TextAlignment="Center" VerticalAlignment="Center"/>
                      <RepeatButton Style="{StaticResource Nudge}" Tag="W+" Content="+" ToolTip="One pixel wider (hold to repeat)"/>
                      <TextBlock Text="Height" Foreground="#9C96A8" FontSize="11" VerticalAlignment="Center" Margin="16,0,6,0"/>
                      <RepeatButton Style="{StaticResource Nudge}" Tag="H-" Content="-" ToolTip="One pixel shorter (hold to repeat)"/>
                      <TextBlock Text="{Binding H}" MinWidth="38" TextAlignment="Center" VerticalAlignment="Center"/>
                      <RepeatButton Style="{StaticResource Nudge}" Tag="H+" Content="+" ToolTip="One pixel taller (hold to repeat)"/>
                    </StackPanel>
                    <TextBox Text="{Binding Says, Mode=TwoWay, UpdateSourceTrigger=PropertyChanged}" Background="#24203A" Foreground="#E8E2D0" BorderBrush="#3A3456" CaretBrush="#E8E2D0" Padding="4,2" Margin="0,3,0,0" MinWidth="306" ToolTip="What this field says on the screen, exactly"/>
                    <TextBlock Text="{Binding ReadText}" Foreground="#9C96A8" FontSize="11" TextWrapping="Wrap" Margin="0,2,0,0"/>
                  </StackPanel>
                </Grid>
              </DataTemplate>
            </ListBox.ItemTemplate>
          </ListBox>
        </DockPanel>
      </Grid>
    </DockPanel>
  </TabItem>
  </TabControl>
  </DockPanel>
</Window>
'@
$window = [Windows.Markup.XamlReader]::Load((New-Object System.Xml.XmlNodeReader $xaml))
# Fits the screen (the tabs scroll or their lists stretch), and comes back at the size and place it was closed at.
$wa = [Windows.SystemParameters]::WorkArea
$window.Width = [Math]::Min(1280, $wa.Width - 30); $window.Height = [Math]::Min(1100, $wa.Height - 30)
$winFile = Join-Path $root 'window.json'
if (Test-Path -LiteralPath $winFile) {
    try {
        $wj = [System.IO.File]::ReadAllText($winFile) | ConvertFrom-Json
        if ($wj.width -ge 760 -and $wj.height -ge 480 -and $wj.width -le $wa.Width + 20 -and $wj.height -le $wa.Height + 20) { $window.Width = $wj.width; $window.Height = $wj.height }
        if ($wj.left -ge $wa.Left - 20 -and $wj.top -ge $wa.Top - 20 -and $wj.left + 200 -le $wa.Right -and $wj.top + 100 -le $wa.Bottom) { $window.WindowStartupLocation = 'Manual'; $window.Left = $wj.left; $window.Top = $wj.top }
        if ($wj.maximized) { $window.WindowState = 'Maximized' }
    } catch { }
}
$window.add_Closing({
    try {
        $b = $window.RestoreBounds
        if ($b.Width -gt 0) { [System.IO.File]::WriteAllText($winFile, (ConvertTo-Json ([ordered]@{ width = [int]$b.Width; height = [int]$b.Height; left = [int]$b.Left; top = [int]$b.Top; maximized = ($window.WindowState -eq 'Maximized') }))) }
    } catch { }
})
$ui = @{}
foreach ($n in 'ReviewKeys', 'ScreenKeys', 'ManageIcons', 'ManageScreens', 'ManageKinds', 'UpdateBanner', 'AfterCard', 'AfterText', 'AfterScreens', 'AfterIcons', 'AfterAudit', 'AfterExport', 'GuideText', 'ScEnemy', 'ScLevel', 'ScStatus', 'ScHit', 'ScCrit', 'StartStop', 'TaskTitle', 'TaskHow', 'TaskCount', 'ResetTasks', 'TasksSince', 'Now', 'TaskList', 'State', 'Elapsed', 'Looked', 'Saved', 'BarSeen', 'LastBar', 'Enemy', 'FolderSize', 'PerSecond', 'SaveEvery', 'TimedRun', 'ScoreCard', 'TimerText', 'ScoreText', 'ScoreDetail', 'BestText', 'OpenFolder', 'DeleteAll', 'Footer',
    'Tabs', 'ReviewTab', 'ReviewFilter', 'ConfirmShown', 'ReloadGlyphs', 'ReviewCount', 'ReviewScore', 'GlyphList',
    'ScreensTab', 'ScreenFilter', 'ScreensRight', 'ScreensRefresh', 'ScreenCount', 'ScreenScore', 'ScreenList',
    'CleanTab', 'ExpiryText', 'ExportSummary', 'ExportProof', 'ExportList', 'ExportOne', 'ExportFree', 'ExportAllFree', 'ExportBar', 'ExportText',
    'GlyphFit', 'GlyphZoomText', 'GlyphInfo', 'GlyphScroll', 'GlyphZoomHost', 'GlyphZoom', 'GlyphBig', 'DpsTab', 'DpsRec', 'ReadersTab', 'ReaderPick', 'ReaderAddFiles', 'ReaderAddRec', 'ReaderMeasure', 'ReaderScore', 'ReaderShots', 'ReaderFit', 'ReaderZoomText', 'ReaderReading', 'ReaderScroll', 'ReaderZoomHost', 'ReaderZoom', 'ReaderPicture', 'ReaderSaved', 'ReaderSave', 'ReaderNotScreen', 'ReaderRemove', 'ReaderF1', 'ReaderO1', 'ReaderU1', 'ReaderF2', 'ReaderO2', 'ReaderU2', 'ReaderF3', 'ReaderO3', 'ReaderU3', 'ReaderF4', 'ReaderO4', 'ReaderU4', 'ReaderAnswer', 'ReaderAnswerLabel', 'ReaderOffers',
    'AuditKind', 'AuditScanText', 'AuditDrop', 'AuditQualityCard', 'AuditQuality', 'AuditScreen', 'AuditFit', 'AuditZoomText', 'AuditScroll', 'AuditZoomHost', 'AuditZoom',
    'AuditTab', 'AuditRec', 'AuditFilter', 'AuditHideRepeats', 'AuditFind', 'AuditBar', 'AuditDps', 'AuditDetail', 'AuditSamples', 'AuditPicture', 'AuditSampleInfo', 'AuditItems', 'AuditCanvas', 'AuditBand', 'AuditRedraw', 'AuditRemove', 'AuditSave', 'AuditNoDamage', 'AuditReset', 'AuditOpenFrame', 'AuditSaved', 'AuditRescore', 'AuditScore') { $ui[$n] = $window.FindName($n) }
# ---------- Questions, file pickers and other programs, in one place (2026-11-22 audit) ----------
# The smoke test answers these itself (Yes, a test file, a test name) and only notes what would have been opened, so
# every button can be pressed without a dialog blocking it or another program starting.
$script:smokeAnswers = $null; $script:smokeOpened = New-Object System.Collections.Generic.List[string]; $script:smokeFiles = @()
function Show-TrainerQuestion([string]$text, [string]$icon = 'Question') {
    if ($null -ne $script:smokeAnswers) { return $(if ($script:smokeAnswers.Count) { [string]$script:smokeAnswers.Dequeue() } else { 'Yes' }) }
    return [string][Windows.MessageBox]::Show($text, 'Pantheon trainer', 'YesNo', $icon)
}
function Show-TrainerMessage([string]$text) { if ($null -ne $script:smokeAnswers) { $script:smokeOpened.Add('message: ' + $text); return }; [void][Windows.MessageBox]::Show($text, 'Pantheon trainer') }
function Open-TrainerPath([string]$path, [switch]$Folder) {
    if ($null -ne $script:smokeAnswers) { $script:smokeOpened.Add($path); return }
    if ($Folder) { Start-Process explorer.exe -ArgumentList ('"' + $path + '"') } else { Start-Process -FilePath $path }
}
function Select-TrainerFiles([string]$title, [string]$filter) {
    if ($null -ne $script:smokeAnswers) { return @($script:smokeFiles) }
    $dlg = New-Object Microsoft.Win32.OpenFileDialog; $dlg.Multiselect = $true; $dlg.Filter = $filter; $dlg.Title = $title
    if (-not $dlg.ShowDialog()) { return @() }
    return @($dlg.FileNames)
}
function Read-TrainerText([string]$prompt, [string]$title) {
    if ($null -ne $script:smokeAnswers) { return 'Smoke test category' }
    return [string][Microsoft.VisualBasic.Interaction]::InputBox($prompt, $title, '')
}
# ---------- Background work (2026-11-22 audit: the window never waits on long work) ----------
# One worker (its own runspace, the module loaded once) runs long jobs one after another: the benchmark, scores,
# measurements, scans. The window shows what it has at once and fills in the rest when a job ends. A job asked for
# again while it runs is run once more afterwards (so the result follows the latest answers).
$script:worker = $null; $script:workQueue = New-Object System.Collections.Generic.List[object]; $script:workNow = $null
$script:moduleFile = Join-Path $PSScriptRoot 'Pantheon.Trainer.psm1'
function Start-Background([string]$Name, [string]$Code, [object[]]$Params = @(), [scriptblock]$Done = $null) {
    if ($script:workNow -and $script:workNow.Name -eq $Name) { $script:workNow.Again = $true; return }
    foreach ($w in $script:workQueue) { if ($w.Name -eq $Name) { $w.Params = $Params; return } }
    $script:workQueue.Add(@{ Name = $Name; Code = $Code; Params = $Params; Done = $Done; Again = $false })
    Invoke-NextBackground
}
function Invoke-NextBackground {
    if ($script:workNow -or -not $script:workQueue.Count) { return }
    if (-not $script:worker) {
        $rs = [System.Management.Automation.Runspaces.RunspaceFactory]::CreateRunspace(); $rs.Open()
        $ps = [PowerShell]::Create(); $ps.Runspace = $rs
        [void]$ps.AddScript('param($m) $ErrorActionPreference = ''Stop''; Import-Module $m; Import-PantheonVision').AddArgument($script:moduleFile); [void]$ps.Invoke(); $ps.Commands.Clear()
        $script:worker = @{ Rs = $rs; Ps = $ps }
    }
    $w = $script:workQueue[0]; $script:workQueue.RemoveAt(0)
    $ps = $script:worker.Ps; $ps.Commands.Clear(); $ps.Streams.Error.Clear()
    [void]$ps.AddScript($w.Code); foreach ($a in $w.Params) { [void]$ps.AddArgument($a) }
    $w.Handle = $ps.BeginInvoke(); $w.Started = [Environment]::TickCount
    $script:workNow = $w
    $workTimer.Start()
}
function Test-BackgroundIdle { return (-not $script:workNow -and -not $script:workQueue.Count) }
$workTimer = New-Object Windows.Threading.DispatcherTimer
$workTimer.Interval = [TimeSpan]::FromMilliseconds(150)
$workTimer.add_Tick({
    $w = $script:workNow
    if (-not $w) { $workTimer.Stop(); return }
    if (-not $w.Handle.IsCompleted) { return }
    $ps = $script:worker.Ps; $res = $null; $err = ''
    try { $res = @($ps.EndInvoke($w.Handle)) | Select-Object -Last 1 } catch { $err = $_.Exception.Message }
    if (-not $err -and $ps.Streams.Error.Count) { $err = [string]$ps.Streams.Error[0] }
    $script:workNow = $null
    if ($err) {
        try { [System.IO.File]::AppendAllText((Join-Path $root 'errors.log'), ('{0}  background {1}: {2}{3}' -f (Get-Date -Format s), $w.Name, $err, [Environment]::NewLine)) } catch { }
        if ($SmokeTest) { $script:smokeFails += ('background ' + $w.Name + ': ' + $err) }
    }
    if ($w.Done) { try { & $w.Done $res $err } catch { try { [System.IO.File]::AppendAllText((Join-Path $root 'errors.log'), ('{0}  after {1}: {2}{3}' -f (Get-Date -Format s), $w.Name, $_.Exception.Message, [Environment]::NewLine)) } catch { }; if ($SmokeTest) { $script:smokeFails += ('after ' + $w.Name + ': ' + $_.Exception.Message) } } }
    if ($w.Again) { $w.Again = $false; $script:workQueue.Add($w) }
    if (Test-BackgroundIdle) { $workTimer.Stop() } else { Invoke-NextBackground }
})
$window.add_Closed({ try { if ($script:worker) { $script:worker.Ps.Stop(); $script:worker.Ps.Dispose(); $script:worker.Rs.Dispose() } } catch { } })
function Request-Benchmark {
    # The benchmark worked out again in the background (only when answers changed: the cache decides), then shown.
    Start-Background 'benchmark' 'param($r) Get-PantheonReadersCached -Root $r -Save' @($root) {
        param($run, $err)
        if (-not $run) { return }
        $script:benchRun = $run
        if ($script:glyphsLoaded) { Show-IconScore }
        if ($script:screens.Count) { Show-ScreenScore $run }
    }
}
# A fault in a button or a list no longer closes the window: it is shown, written to errors.log, and the window carries on.
$window.Dispatcher.add_UnhandledException({
    param($sender, $e)
    $e.Handled = $true
    if ($SmokeTest) { $script:smokeFails += ('delayed: ' + $e.Exception.Message); return }
    $msg = $e.Exception.Message; if ($e.Exception.InnerException) { $msg = $e.Exception.InnerException.Message }
    try { [System.IO.File]::AppendAllText((Join-Path $root 'errors.log'), ('{0}  {1}{2}{3}{2}' -f (Get-Date -Format s), $msg, [Environment]::NewLine, $e.Exception.ToString())) } catch { }
    [void][Windows.MessageBox]::Show(('Something went wrong, but your answers so far are saved:' + [Environment]::NewLine + $msg + [Environment]::NewLine + [Environment]::NewLine + 'Details are in errors.log in the trainer folder.'), 'Pantheon trainer', 'OK', 'Warning')
})
$ui.Footer.Text = 'Looks only at the Warframe window (its own picture, also when it is behind other windows; never the screen). Never clicks, presses keys or reads the game''s memory; while recording, and only while the game is in front, it only checks whether E, Q, Esc or a mouse button is down (to start a burst). Saves to ' + $root + ' and sends nothing anywhere.'
# A notice when the trainer's files change while it is open (an update): the open window still runs the old version.
$script:codeFiles = @{}
foreach ($f in @((Join-Path $PSScriptRoot 'Pantheon-Trainer.ps1'), (Join-Path $PSScriptRoot 'Pantheon.Trainer.psm1'), (Join-Path (Split-Path $PSScriptRoot -Parent) 'helper\PantheonVision.cs'))) { if (Test-Path -LiteralPath $f) { $script:codeFiles[$f] = (Get-Item -LiteralPath $f).LastWriteTimeUtc } }
$codeTimer = New-Object Windows.Threading.DispatcherTimer
$codeTimer.Interval = [TimeSpan]::FromSeconds(10)
$codeTimer.add_Tick({ foreach ($f in @($script:codeFiles.Keys)) { $t = (Get-Item -LiteralPath $f -ErrorAction SilentlyContinue).LastWriteTimeUtc; if ($t -and $t -ne $script:codeFiles[$f]) { $ui.UpdateBanner.Visibility = 'Visible'; $codeTimer.Stop(); break } } })
$codeTimer.Start()

$brush = New-Object Windows.Media.BrushConverter
$gold = $brush.ConvertFromString('#D9A336'); $text = $brush.ConvertFromString('#E8E2D0'); $dim = $brush.ConvertFromString('#9C96A8'); $green = $brush.ConvertFromString('#7FC97F')
$units = @{ barFrames = 'frames with an enemy''s bar'; noBarFrames = 'frames with no enemy bar'; kills = 'enemies finished'; fullFights = 'full fights'; bucketsCovered = 'levels of the bar'
    lowFrames = 'frames with a nearly empty bar'; killsSure = 'enemies seen to the end'; namedFrames = 'frames with the name read'; greenFrames = 'frames with a green part'
    greenWithDot = 'frames with green and a damage-over-time status'; unknownIconFrames = 'frames with a new icon'; reviewedIcons = 'icons reviewed' }

# ---------- Tasks ----------
$script:curriculum = Get-PantheonTrainerCurriculum
$script:base = Import-PantheonTrainerCoverage -Folder $root
$script:rows = @{}
foreach ($task in $script:curriculum) {
    $g = New-Object Windows.Controls.Grid
    $g.Margin = '0,2,0,2'
    foreach ($w in 22, -1, 90) { $c = New-Object Windows.Controls.ColumnDefinition; $c.Width = $(if ($w -lt 0) { New-Object Windows.GridLength(1, 'Star') } else { New-Object Windows.GridLength($w) }); $g.ColumnDefinitions.Add($c) }
    $mark = New-Object Windows.Controls.TextBlock; $title = New-Object Windows.Controls.TextBlock; $count = New-Object Windows.Controls.TextBlock
    $title.Text = $task.title; $title.TextTrimming = 'CharacterEllipsis'; $count.TextAlignment = 'Right'; $count.Foreground = $dim
    [Windows.Controls.Grid]::SetColumn($title, 1); [Windows.Controls.Grid]::SetColumn($count, 2)
    [void]$g.Children.Add($mark); [void]$g.Children.Add($title); [void]$g.Children.Add($count)
    [void]$ui.TaskList.Children.Add($g)
    $script:rows[$task.id] = @{ Mark = $mark; Title = $title; Count = $count }
}

$script:session = $null
$script:glyphs = @()
$script:summary = $null
$script:taskZero = $null       # the session's summary when Reset was pressed (counts start from there)
$script:lastSummary = $null    # the last stopped recording's summary (shown until Start or Reset)
$script:taskSince = [DateTimeOffset]::UtcNow.ToUnixTimeMilliseconds()
$script:reviewedSince = 0
$script:current = $null
$script:noteText = ''; $script:noteUntil = 0

function Get-Unit($task) { if ($task.Metric -like 'colour.*') { 'frames' } elseif ($units.ContainsKey($task.Metric)) { $units[$task.Metric] } else { '' } }

function Update-Tasks {
    # Counts this session: since Start (or Reset), from the recording in progress or the last one stopped.
    $script:summary = if ($script:session) { Get-PantheonTrainerSummary $script:session.Coverage } elseif ($script:lastSummary) { Add-PantheonTrainerSummary @($script:lastSummary) } else { Add-PantheonTrainerSummary @() }
    $script:summary.reviewedIcons = $script:reviewedSince
    $tasks = @(Get-PantheonTrainerTasks -Curriculum $script:curriculum -Summary $script:summary -Zero $script:taskZero)
    foreach ($t in $tasks) {
        $r = $script:rows[$t.Id]
        $r.Mark.Text = if ($t.Done) { [string][char]0x2713 } elseif ($t.Current) { [string][char]0x25B6 } else { [string][char]0x2022 }
        $r.Mark.Foreground = if ($t.Done) { $green } elseif ($t.Current) { $gold } else { $dim }
        $r.Title.Foreground = if ($t.Current) { $gold } elseif ($t.Done) { $dim } else { $text }
        $r.Title.FontWeight = if ($t.Current) { 'SemiBold' } else { 'Normal' }
        $r.Count.Text = '{0:N0}' -f $t.Have
    }
    $cur = $tasks | Where-Object { $_.Current } | Select-Object -First 1
    if ($script:session -and $script:current -and (-not $cur -or $cur.Id -ne $script:current.Id)) {
        $script:noteText = 'Task done: ' + $script:current.Title + '.' + $(if ($cur) { ' Next: ' + $cur.Title + '.' } else { ' That was the last one.' })
        $script:noteUntil = [Environment]::TickCount + 4000
    }
    $script:current = $cur
    if ($cur) {
        $ui.TaskTitle.Text = $cur.Title
        $ui.TaskHow.Text = $cur.How
        $ui.TaskCount.Text = 'Seen this session: {0:N0} {1}' -f $cur.Have, (Get-Unit $cur)
    } else {
        $ui.TaskTitle.Text = 'All tasks done'
        $ui.TaskHow.Text = 'Thank you. Recording more still helps; new tasks appear here as Pantheon''s readers learn more.'
        $ui.TaskCount.Text = ''
    }
}

function Update-ReviewedSince {
    # Icons reviewed this session (answers saved since Start or Reset).
    $since = $script:taskSince
    $script:reviewedSince = @((Get-PantheonGlyphReviews -Root $root).Values | Where-Object { [long](Get-PantheonValue $_ 'at' 0) -ge $since }).Count
}
function Reset-TaskCounts([switch]$NewSession) {
    # Counts start again from 0: at Start (a new session), or when Reset is pressed (also in the middle of a recording).
    $script:taskSince = [DateTimeOffset]::UtcNow.ToUnixTimeMilliseconds()
    $script:taskZero = $null
    if ($script:session -and -not $NewSession) {
        # The recorder may be in the middle of a look: read the tally between looks.
        $lk = if ($script:rec) { $script:rec.Ctl.Lock } else { $null }
        if ($lk) { [System.Threading.Monitor]::Enter($lk) }
        try { $script:taskZero = Get-PantheonTrainerSummary $script:session.Coverage } finally { if ($lk) { [System.Threading.Monitor]::Exit($lk) } }
    }
    $script:lastSummary = $null
    $script:reviewedSince = 0
    $script:current = $null
    $ui.TasksSince.Text = 'SEEN THIS SESSION (SINCE {0})' -f ([DateTimeOffset]::FromUnixTimeMilliseconds($script:taskSince).LocalDateTime.ToString('HH:mm'))
    Update-Tasks
}
function Get-NowText($bar) {
    # What the reader sees the player doing, and whether it counts toward the current task.
    $cur = $script:current; $cov = $script:session.Coverage
    $parts = @()
    if ($cov.Event -eq 'likely') {
        $k = $cov.LastKill
        $script:noteText = $(if ($k -and $k.name) { $k.name } else { 'Enemy' }) + ' probably finished (its bar was dropping when the plate vanished).'
        $script:noteUntil = [Environment]::TickCount + 2500
    }
    if ($cov.Event -eq 'kill') {
        $k = $cov.LastKill
        $script:noteText = $(if ($k -and $k.name) { $k.name } else { 'Enemy' }) + ' finished' + $(if ($k -and $k.sure) { ' (bar seen empty)' } else { '' }) + '.' + $(if ($cur -and ($cur.Metric -eq 'kills' -or $cur.Metric -eq 'fullFights')) { ' That counts toward this task.' } else { '' })
        $script:noteUntil = [Environment]::TickCount + 2500
    }
    if ($bar.Found) {
        $cols = (@($bar.Runs | ForEach-Object { $_.Colour } | Where-Object { $_ -ne 'damage' } | Select-Object -Unique) -join ' and ')
        $who = 'Enemy'
        $sh = $script:session.Shown
        if ($sh -and $sh.Name) { $who = $sh.Name + $(if ($sh.Faction) { ' (' + $sh.Faction + ')' } else { '' }) + $(if ($sh.Level) { ', level ' + $sh.Level } else { '' }) }
        $parts += '{0} in view: {1} bar, {2:P0} left.' -f $who, $cols, $bar.Fill
        $dpsNow = Get-PantheonFightDpsNow -Cov $script:session.Coverage -Now 0
        if ($dpsNow -ge 0) { $parts += 'Damage on it so far: about {0:N0} HP a second (from the bar).' -f $dpsNow }
        # The estimate from the damage numbers read in the last 10 seconds.
        $sess = $script:session; $tNow = [DateTimeOffset]::UtcNow.ToUnixTimeMilliseconds()
        $recent = @($sess.Hits | Where-Object { $tNow - $_.t -le 10000 })
        if ($recent.Count -ge 3) {
            $e = Get-PantheonDpsEstimate -State $sess -Hits $recent
            $parts += 'Damage numbers read (last 10 s): {0}, average hit {1:N0}; {2}{3:N1} shots a second ({4}) -> estimated {5:N0} DPS.' -f $e.hits, $e.avgHit, $(if ($e.weapon) { $e.weapon + ', ' } else { '' }), $e.fireRate, $e.rateFrom, $e.dps
        }
        $pl = $script:session.LastPlate
        $dots = @()
        if ($pl -and $pl.Statuses.Count) {
            $parts += 'Statuses: ' + ((@($pl.Statuses.Keys) | ForEach-Object { $_ + ' ' + $pl.Statuses[$_] }) -join ', ') + '.'
            $dots = @(@($pl.Statuses.Keys) | Where-Object { 'Slash', 'Heat', 'Toxin', 'Gas', 'Electricity' -contains $_ })
        }
        if ($bar.Damage -gt 0) {
            $g = 'Green part (damage the DoTs will still do): {0:P0} of the bar, health now {1:P0}' -f $bar.Damage, ($bar.Fill + $bar.Damage)
            if ($sh -and $sh.Hp -gt 0) { $g += ', about {0:N0} HP' -f $sh.Hp }
            if ($dots.Count) { $g += ', from ' + ($dots -join ' and ') }
            $parts += $g + '.'
        }
        $f = $cov.Fight
        if ($f -and $f.Start - $f.Last -ge 0.05) { $parts += 'Its bar is dropping: keep going.' }
        if ($cur) {
            $m = $cur.Metric
            if ($m -eq 'barFrames') { $parts += 'Counts toward this task.' }
            elseif ($m -like 'colour.*') { if (@($bar.Runs | Where-Object { $_.Colour -eq $m.Substring(7) }).Count) { $parts += 'Counts toward this task.' } else { $parts += 'This task needs a ' + $m.Substring(7) + ' bar.' } }
            elseif ($m -eq 'bucketsCovered') { $b = [Math]::Min(9, [int][Math]::Floor($bar.Fill * 10)); if ($script:summary.buckets[$b] -lt [int]$cur.PerBucket) { $parts += 'This level still counts.' } else { $parts += 'This level is covered: bring the bar to another level.' } }
            elseif ($m -eq 'kills' -or $m -eq 'fullFights') { if ($m -eq 'fullFights' -and $f -and $f.Start -lt 0.9) { $parts += 'This enemy was already hurt when first seen, so it will count as finished but not as a full fight.' } else { $parts += 'Finish it with the bar in view to count.' } }
            elseif ($m -eq 'noBarFrames') { $parts += 'This task needs moments with no enemy bar: look away from enemies.' }
        }
    } else {
        $parts += 'No enemy health bar in view.'
        if ($cur) {
            if ($cur.Metric -eq 'noBarFrames') { $parts += 'Counts toward this task.' } else { $parts += 'Aim at an enemy.' }
        }
    }
    $v = $script:session.LastValue
    if ($v) { $parts += $(if ('useful', 'death', 'sample', 'screen' -contains $v.Class) { 'Frame kept: ' + $v.Why + '.' } else { 'Frame skipped: ' + $v.Why + '.' }) }
    $line = $parts -join ' '
    if ([Environment]::TickCount -lt $script:noteUntil) { $line = $script:noteText + "`n" + $line }
    return $line
}


# ---------- Export (plan 15, phase P1) ----------
$expireDays = 3; $expireGB = 0.5   # (2026-12-26) 1 GB before, more than the whole folder may hold now. (2026-12-25) 14 days and 3 GB before. The days count only with proven readers and sure readings
function Format-Bytes([long]$b) { if ($b -ge 1GB) { '{0:N2} GB' -f ($b / 1GB) } else { '{0:N0} MB' -f ($b / 1MB) } }
function Update-ExportUi {
    $window.Dispatcher.Invoke([action]{ }, [Windows.Threading.DispatcherPriority]::Background)
}
function Show-ExportTab {
    $sel = if ($ui.ExportList.SelectedItem) { $ui.ExportList.SelectedItem.Data.Name } else { '' }
    $states = @(Get-PantheonRecordingStates -Root $root -ExpireDays $expireDays -ExpireGB $expireGB)
    $items = @(foreach ($r in $states) {
        $state = if ($r.FramesDeleted) { 'exported, frames deleted' } elseif ($r.Exported) { 'exported ' + [DateTimeOffset]::FromUnixTimeMilliseconds([long]$r.Exported.at).LocalDateTime.ToString('MM-dd HH:mm') } else { 'not exported' }
        $exp = if (-not $r.Frames) { '' } elseif ($r.Held) { 'kept for now' } elseif ($r.Expired) { 'expires now' } elseif ($r.Stays) { 'kept as an example' } else { 'expires ' + $r.ExpiresAt.ToString('MM-dd') }
        $e = New-Object PantheonTrainer.AuditEntry; $e.Data = $r
        $e.Label = '{0}  {1,5} frames {2,9}   icons {3,4}/{4,-4} answered   {5,-26} {6}' -f $r.Name, $r.Frames, $(if ($r.Frames) { Format-Bytes $r.Bytes } else { '-' }), $r.IconsAnswered, $r.Icons, $state, $exp
        $e
    })
    $ui.ExportList.ItemsSource = $items
    $pick = @($items | Where-Object { $_.Data.Name -eq $sel }) + @($items | Where-Object { $_.Data.Frames }) + @($items)
    if ($pick.Count) { $ui.ExportList.SelectedItem = $pick[0] }
    $onDisk = [long](Get-PantheonTotal $states 'Bytes')
    $mf = Join-Path $root 'dataset\manifest.json'
    $m = if (Test-Path -LiteralPath $mf) { try { [System.IO.File]::ReadAllText($mf) | ConvertFrom-Json } catch { $null } } else { $null }
    $ui.ExportSummary.Text = if ($m) { 'Dataset: {0} recordings, {1:N0} icons ({2:N0} answered), {3:N0} damage numbers ({4:N0} answered), {5} reserve frames - {6}. Frames still on disk: {7}.' -f @($m.recordings).Count, $m.counts.icons, $m.counts.iconsAnswered, $m.counts.numbers, $m.counts.numbersAnswered, $m.counts.reserve, (Format-Bytes ([long]$m.bytes)), (Format-Bytes $onDisk) }
        else { 'Nothing exported yet. Frames on disk: {0} in {1} recordings.' -f (Format-Bytes $onDisk), $states.Count }
    $ui.ExpiryText.Text = 'Recordings you do not export are exported and their frames deleted automatically (oldest first) when frames on disk pass {1} GB. For their age, {0} days, only those go whose readers are proven and whose readings you have all answered. Nothing you answered is lost either way. Those from before {2} are kept for now.' -f $expireDays, $expireGB, (Get-PantheonPictureHold).ToLocalTime().ToString('yyyy-MM-dd HH:mm')
    $ui.ExportOne.IsEnabled = -not $script:session; $ui.ExportFree.IsEnabled = -not $script:session; $ui.ExportAllFree.IsEnabled = -not $script:session
}
function Show-ExportProof {
    # Nothing learned is lost: the icon score from the dataset's copy of the answers equals the one from the answers.
    if (-not (Test-Path -LiteralPath (Join-Path $root 'dataset\manifest.json'))) { $ui.ExportProof.Text = ''; return }
    try {
        $a = Measure-PantheonIconScore -Root $root; $b = Measure-PantheonIconScore -Root $root -FromDataset
        $same = $a.Icons -eq $b.Icons -and $a.WithRight -eq $b.WithRight -and $a.BaseRight -eq $b.BaseRight
        $ui.ExportProof.Foreground = $(if ($same) { $green } else { $gold })
        $ui.ExportProof.Text = if ($same) { 'Check: the icon reading score from the dataset is the same as from your answers ({0} of {1} right), so nothing learned was lost.' -f $b.WithRight, $b.Icons }
            else { 'Check: the dataset gives {0} of {1}, your answers {2} of {3} - export again to bring the dataset up to date.' -f $b.WithRight, $b.Icons, $a.WithRight, $a.Icons }
    } catch { $ui.ExportProof.Text = 'Check not available: ' + $_.Exception.Message }
}
function Invoke-Export([object[]]$Recordings, [switch]$Free, [scriptblock]$Then = $null) {
    # Export in the background (2026-11-22 audit: it took 40 s or more with the window frozen); progress shown here.
    if ($script:session -or -not $Recordings.Count -or $script:exportProg) { return }
    $ui.StartStop.IsEnabled = $false; $ui.ExportOne.IsEnabled = $false; $ui.ExportFree.IsEnabled = $false; $ui.ExportAllFree.IsEnabled = $false
    $script:exportProg = [hashtable]::Synchronized(@{ N = 0; Of = $Recordings.Count; K = 0; Tot = 1; Name = ''; Free = [bool]$Free })
    $script:exportThen = $Then
    $code = 'param($r, $dirs, $free, $p) $freed = 0L; $n = 0; foreach ($d in $dirs) { $n++; $p.N = $n; $p.Name = (Split-Path $d -Leaf); $p.K = 0; [void](Export-PantheonRecording -Root $r -Dir $d -Progress { param($k, $tot) $p.K = $k; $p.Tot = $tot }.GetNewClosure()); if ($free) { $freed += Remove-PantheonRecordingFrames -Root $r -Dir $d } }; $freed'
    Start-Background 'export' $code @($root, @($Recordings | ForEach-Object { $_.Dir }), [bool]$Free, $script:exportProg) {
        param($freed, $err)
        $x = $script:exportProg; $script:exportProg = $null; $exportTimer.Stop()
        $ui.ExportBar.Value = 1
        $ui.ExportText.Text = $(if ($err) { 'Problem: ' + $err } else { 'Exported {0} recording(s){1}.' -f $x.Of, $(if ($x.Free) { ' and deleted their frames: ' + (Format-Bytes ([long]$freed)) + ' freed' } else { '' }) })
        $ui.StartStop.IsEnabled = $true
        $script:rootBytes = Get-PantheonTrainerSize -Folder $root
        if (Get-Command Show-Folder -ErrorAction SilentlyContinue) { Show-Folder }
        Show-ExportTab; Show-ExportProof
        if ($script:exportThen) { & $script:exportThen; $script:exportThen = $null }
    }
    $exportTimer.Start()
}
$exportTimer = New-Object Windows.Threading.DispatcherTimer
$exportTimer.Interval = [TimeSpan]::FromMilliseconds(250)
$exportTimer.add_Tick({
    $x = $script:exportProg; if (-not $x) { $exportTimer.Stop(); return }
    $ui.ExportBar.Value = [Math]::Min(1.0, ((($x.N - 1) + $x.K / [Math]::Max(1, $x.Tot)) / [Math]::Max(1, $x.Of)))
    $ui.ExportText.Text = 'Exporting {0} ({1} of {2}) in the background...' -f $x.Name, $x.N, $x.Of
})
function Confirm-Free([object[]]$Recordings) {
    $b = [long](Get-PantheonTotal $Recordings 'Bytes')
    $answer = Show-TrainerQuestion ('Export {0} recording(s), then delete their {1:N0} frames ({2})? Your answers, the icon and number pictures, about 10 whole frames from each and the logs go into the dataset first. The deleted frames cannot be brought back.' -f $Recordings.Count, (Get-PantheonTotal $Recordings 'Frames'), (Format-Bytes $b)) 'Warning'
    return $answer -eq 'Yes'
}
$ui.ExportOne.add_Click({ if ($ui.ExportList.SelectedItem) { Invoke-Export @($ui.ExportList.SelectedItem.Data) } })
$ui.ExportFree.add_Click({
    if (-not $ui.ExportList.SelectedItem) { return }
    $r = $ui.ExportList.SelectedItem.Data
    if (-not $r.Frames) { Invoke-Export @($r); return }
    if (Confirm-Free @($r)) { Invoke-Export @($r) -Free }
})
$ui.ExportAllFree.add_Click({
    $all = @($ui.ExportList.ItemsSource | ForEach-Object { $_.Data } | Where-Object { $_.Frames })
    if (-not $all.Count) { $ui.ExportText.Text = 'No recording has frames left to delete.'; return }
    if (Confirm-Free $all) { Invoke-Export $all -Free }
})
$ui.Tabs.add_SelectionChanged({
    param($sender, $e)
    if ($e.OriginalSource -ne $ui.Tabs) { return }
    if ($ui.Tabs.SelectedItem -eq $ui.CleanTab -and -not $script:session) { Show-ExportTab; Show-ExportProof }
})
function Invoke-Expiry {
    # On opening (never while recording): recordings past their time are exported, then their frames deleted - in the
    # background, so the window opens at once; Start recording waits until it is done.
    $ui.StartStop.IsEnabled = $false
    Start-Background 'expiry' 'param($r, $d, $g, $c, $p) @(Invoke-PantheonExpiry -Root $r -ExpireDays $d -ExpireGB $g); Import-Module $c, $p -DisableNameChecking; [void](Clear-PantheonReadPictures -Root $r); [void](Limit-PantheonTrainerData -Root $r)' @($root, $expireDays, $expireGB, (Join-Path $PSScriptRoot 'Pantheon.TrainerClean.psm1'), (Join-Path $PSScriptRoot '..\helper\Pantheon.PictureData.psm1')) {
        param($done, $err)
        if (-not $script:session) { $ui.StartStop.IsEnabled = $true }
        if ($err) { $ui.ExportText.Text = 'Expiry problem: ' + $err; return }
        $done = @($done | Where-Object { $_ })
        if ($done.Count) {
            $ui.ExportText.Text = 'Expired and exported: ' + (($done | ForEach-Object { '{0} ({1}, {2} freed)' -f $_.Name, $_.Why, (Format-Bytes $_.Freed) }) -join '; ') + '.'
            $script:rootBytes = Get-PantheonTrainerSize -Folder $root; Show-Folder
        }
    }
}

# ---------- Review icons ----------
if (-not ('PantheonTrainer.ReviewItem' -as [type])) {
    Add-Type -ReferencedAssemblies WindowsBase, PresentationCore, System.Xaml -TypeDefinition @'
using System.ComponentModel;
namespace PantheonTrainer {
    // One caught icon in the Review icons list (a typed class so WPF can show its picture and live state).
    public class ReviewItem : INotifyPropertyChanged {
        public event PropertyChangedEventHandler PropertyChanged;
        void Changed(string n) { var h = PropertyChanged; if (h != null) h(this, new PropertyChangedEventArgs(n)); }
        public string Id { get; set; }
        // The picture is loaded the first time a row is drawn (only rows on screen are, the list is virtualised):
        // a list of 8,000 icons no longer loads 8,000 pictures first (2026-11-22 audit).
        public string PicturePath { get; set; }
        System.Windows.Media.ImageSource picture;
        public System.Windows.Media.ImageSource Picture {
            get {
                if (picture == null && !string.IsNullOrEmpty(PicturePath)) {
                    try {
                        var bi = new System.Windows.Media.Imaging.BitmapImage();
                        bi.BeginInit(); bi.UriSource = new System.Uri(PicturePath); bi.CacheOption = System.Windows.Media.Imaging.BitmapCacheOption.OnLoad; bi.EndInit(); bi.Freeze();
                        picture = bi;
                    } catch { PicturePath = null; }
                }
                return picture;
            }
            set { picture = value; }
        }
        string guessName; public string GuessName { get { return guessName; } set { guessName = value; Changed("GuessName"); } }
        string guessText; public string GuessText { get { return guessText; } set { guessText = value; Changed("GuessText"); } }
        string detail; public string Detail { get { return detail; } set { detail = value; Changed("Detail"); } }
        public string[] Options { get; set; }
        public string Bits { get; set; }
        string chosen; public string Chosen { get { return chosen; } set { chosen = value; Changed("Chosen"); Changed("ChosenText"); } }
        public string ChosenText { get { return string.IsNullOrEmpty(chosen) ? "Choose..." : chosen; } }
        bool reviewed; public bool Reviewed { get { return reviewed; } set { reviewed = value; Changed("Reviewed"); } }
        string state; public string State { get { return state; } set { state = value; Changed("State"); } }
    }
}
'@
}
# ---------- Pan and zoom (owner, 2026-11-22): mouse wheel zooms at the pointer, right-drag pans, Fit shows it all ----------
$script:zoomViews = @{}
function Register-ZoomView([string]$name, $sv, $scale, $image, $label) {
    $script:zoomViews[$name] = @{ Sv = $sv; Scale = $scale; Image = $image; Label = $label; Drag = $null }
    $sv.Tag = $name
    $sv.add_PreviewMouseWheel({
        param($sender, $e)
        $v = $script:zoomViews[[string]$sender.Tag]; if (-not $v -or -not $v.Image.Source) { return }
        $e.Handled = $true
        $f = if ($e.Delta -gt 0) { 1.25 } else { 0.8 }
        Set-ZoomLevel $v ($v.Scale.ScaleX * $f) ($e.GetPosition($sender))
    })
    $sv.add_PreviewMouseRightButtonDown({
        param($sender, $e)
        $v = $script:zoomViews[[string]$sender.Tag]; if (-not $v) { return }
        $v.Drag = @{ P = $e.GetPosition($sender); H = $sender.HorizontalOffset; V = $sender.VerticalOffset }
        [void]$sender.CaptureMouse(); $sender.Cursor = [Windows.Input.Cursors]::SizeAll; $e.Handled = $true
    })
    $sv.add_PreviewMouseMove({
        param($sender, $e)
        $v = $script:zoomViews[[string]$sender.Tag]; if (-not $v -or -not $v.Drag) { return }
        $p = $e.GetPosition($sender)
        $sender.ScrollToHorizontalOffset($v.Drag.H - ($p.X - $v.Drag.P.X)); $sender.ScrollToVerticalOffset($v.Drag.V - ($p.Y - $v.Drag.P.Y))
    })
    $sv.add_PreviewMouseRightButtonUp({
        param($sender, $e)
        $v = $script:zoomViews[[string]$sender.Tag]; if (-not $v -or -not $v.Drag) { return }
        $v.Drag = $null; $sender.ReleaseMouseCapture(); $sender.Cursor = $null; $e.Handled = $true
    })
}
function Set-ZoomLevel($v, [double]$z, $at = $null) {
    # Zoom to $z (1 = fitted), keeping the point under the mouse ($at, in the viewer) where it is.
    $z = [Math]::Max(1.0, [Math]::Min(16.0, $z))
    $sv = $v.Sv; $old = $v.Scale.ScaleX
    if (-not $at) { $at = New-Object Windows.Point(($sv.ViewportWidth / 2), ($sv.ViewportHeight / 2)) }
    $cx = ($sv.HorizontalOffset + $at.X) / $old; $cy = ($sv.VerticalOffset + $at.Y) / $old
    $v.Scale.ScaleX = $z; $v.Scale.ScaleY = $z
    $sv.UpdateLayout()
    $sv.ScrollToHorizontalOffset($cx * $z - $at.X); $sv.ScrollToVerticalOffset($cy * $z - $at.Y)
    if ($v.Label) { $v.Label.Text = 'Zoom {0:0.#}x   wheel: zoom   right-drag: pan' -f $z }
}
function Get-ZoomFit($v, [double]$w, [double]$h) {
    # The scale that fits a $w x $h picture in the viewer (up to 16x for small pictures such as icons).
    $sv = $v.Sv
    $vw = [Math]::Max(100.0, $(if ($sv.ActualWidth -gt 0) { $sv.ActualWidth - 4 } else { 600.0 })); $vh = [Math]::Max(100.0, $(if ($sv.ActualHeight -gt 0) { $sv.ActualHeight - 4 } else { 500.0 }))
    return [Math]::Min(16.0, [Math]::Min($vw / [Math]::Max(1.0, $w), $vh / [Math]::Max(1.0, $h)))
}
function Set-ZoomFit($v, [double]$w, [double]$h) {
    # Shows a $w x $h picture fitted to the viewer (zoom 1).
    $sv = $v.Sv
    $k = Get-ZoomFit $v $w $h
    $v.Image.Width = $w * $k; $v.Image.Height = $h * $k
    $v.Scale.ScaleX = 1; $v.Scale.ScaleY = 1; $sv.ScrollToHorizontalOffset(0); $sv.ScrollToVerticalOffset(0)
    if ($v.Label) { $v.Label.Text = 'Zoom 1x   wheel: zoom   right-drag: pan' }
}
Register-ZoomView 'glyph' $ui.GlyphScroll $ui.GlyphZoom $ui.GlyphBig $ui.GlyphZoomText
Register-ZoomView 'audit' $ui.AuditScroll $ui.AuditZoom $ui.AuditPicture $ui.AuditZoomText
$ui.GlyphFit.add_Click({ $v = $script:zoomViews['glyph']; if ($ui.GlyphBig.Source) { Set-ZoomFit $v $ui.GlyphBig.Source.PixelWidth $ui.GlyphBig.Source.PixelHeight } })
$ui.AuditFit.add_Click({ if ($script:auditSrc) { Set-ZoomFit $script:zoomViews['audit'] $script:auditSrc.Width $script:auditSrc.Height } })
function Show-GlyphZoom {
    # The selected icon, large, with the frame it came from when that was kept (owner: pan and zoom on the sample).
    $row = $ui.GlyphList.SelectedItem
    if (-not $row -or -not $script:picturePaths.ContainsKey($row.Id)) { $ui.GlyphBig.Source = $null; $ui.GlyphInfo.Text = ''; return }
    $pic = New-GlyphPicture $script:picturePaths[$row.Id]
    $ui.GlyphBig.Source = $pic
    if ($pic) { Set-ZoomFit $script:zoomViews['glyph'] $pic.PixelWidth $pic.PixelHeight }
    $ui.GlyphInfo.Text = $row.GuessText + $(if ($row.Chosen) { '; your answer: ' + $row.Chosen } else { '' }) + "`n" + $row.Detail
}
$ui.GlyphList.add_SelectionChanged({ param($sender, $e) if ($e.OriginalSource -eq $ui.GlyphList) { Show-GlyphZoom } })

$statusOptions = @('Impact', 'Puncture', 'Slash', 'Heat', 'Cold', 'Electricity', 'Toxin', 'Blast', 'Radiation', 'Gas', 'Magnetic', 'Viral', 'Corrosive', 'Not a status', 'Unsure')
$script:glyphs = @()
function Format-ReviewConfidence($i) {
    # 'confidence 92%, kept for review at or below 70%' for a row (owner: the moving threshold).
    if (-not $i) { return '' }
    $t = if ($i.Threshold -lt 0) { 'always reviewed until measured' } else { 'kept for review at or below {0:P0}' -f $i.Threshold }
    return 'confidence {0:P0}, {1}' -f $i.Confidence, $t
}
$script:picturePaths = @{}; $script:glyphsLoaded = $false
function New-GlyphPicture([string]$path) {
    try {
        $bi = New-Object Windows.Media.Imaging.BitmapImage
        $bi.BeginInit(); $bi.UriSource = New-Object System.Uri($path); $bi.CacheOption = 'OnLoad'; $bi.EndInit(); $bi.Freeze()
        return $bi
    } catch { return $null }
}
$script:glyphDone = 0
function Update-ReviewCount {
    # (The reviewed count is kept as a number: counting 8,000 icons after every answer was slow - 2026-11-22 audit.)
    $all = $script:glyphs.Count; $done = $script:glyphDone
    $ui.ReviewCount.Text = '{0} icons caught, {1} reviewed, {2} not reviewed. Showing {3}.' -f $all, $done, ($all - $done), $ui.GlyphList.Items.Count
    if ($script:queue) { $ui.ReviewCount.Text += ' Helps most: this batch of {0}{1}; {2} more for later batches; {3} accepted without asking (confidence above the threshold for their kind; see Accepted without asking).' -f (@($script:queue.Ask).Count + @($script:queue.Spot).Count), $(if (@($script:queue.Spot).Count) { ' (' + @($script:queue.Spot).Count + ' spot checks)' } else { '' }), $script:queue.Later, $script:queue.Skipped }
}
function Show-Glyphs {
    $f = [string]$ui.ReviewFilter.SelectedItem
    $list = @(switch -Regex ($f) {
        '^Helps most' {
            # The queue (plan 15): kinds not at baseline and readings the trainer is unsure of, unsure first, then a few
            # spot checks of confident ones.
            $byId = @{}; foreach ($g in $script:glyphs) { $byId[$g.Id] = $g }
            $pickQ = @(); if ($script:queue) { $pickQ = @(@($script:queue.Ask) + @($script:queue.Spot) | Where-Object { $_ }) }
            @($pickQ | ForEach-Object { $byId[[string]$_.Id] } | Where-Object { $_ -and -not $_.Reviewed })
        }
        '^Needs review' { $byId = @{}; foreach ($g in $script:glyphs) { $byId[$g.Id] = $g }; $q = @(); if ($script:queue) { $q = @($script:queue.Review) }; @($q | ForEach-Object { $byId[[string]$_.Id] } | Where-Object { $_ -and -not $_.Reviewed }) }
        '^Accepted without asking' { $byId = @{}; foreach ($g in $script:glyphs) { $byId[$g.Id] = $g }; $q = @(); if ($script:queue) { $q = @($script:queue.Auto) }; @($q | ForEach-Object { $byId[[string]$_.Id] } | Where-Object { $_ -and -not $_.Reviewed }) }
        '^Reverse review' {
            # Answered icons, least sure first (owner): each read again with what the other recordings taught; a reading
            # that disagrees with your answer first, then the farthest matches. Worked out in the background and kept
            # until the answers change (2026-11-22 audit: it took up to 40 s with the window waiting).
            $ak = Get-AnswersKey 'reviewed-glyphs.json'
            if (-not $script:iconDoubt -or $script:iconDoubtKey -ne $ak) {
                $ui.ReviewCount.Text = 'Reverse review: working out how sure each answer is (in the background)...'
                Start-Background 'icon doubt' 'param($r) Get-PantheonAnswerDoubt -Root $r -Field icons' @($root) { param($d, $err) if ($d) { $script:iconDoubt = $d; $script:iconDoubtKey = Get-AnswersKey 'reviewed-glyphs.json'; if ([string]$ui.ReviewFilter.SelectedItem -like 'Reverse review*') { Show-Glyphs } } }
                if (-not $script:iconDoubt) { $script:iconDoubt = @{} }
            }
            $d = $script:iconDoubt
            @($script:glyphs | Where-Object { $_.Reviewed -and $d.ContainsKey([string]$_.Id) } | Sort-Object { $d[[string]$_.Id].Sure }, Id | ForEach-Object {
                $x = $d[[string]$_.Id]
                $_.Detail = 'Reverse review: from your other recordings the trainer reads {0} ({1} of 256 cells differ){2}' -f $(if ($x.Got) { $x.Got } else { 'nothing' }), $x.Distance, $(if ($x.Right) { ', agreeing with your answer' } else { ' - not your answer' })
                $_ })
        }
        '^Not reviewed' { @($script:glyphs | Where-Object { -not $_.Reviewed }) }
        '^Reviewed' { @($script:glyphs | Where-Object { $_.Reviewed }) }
        '^Guess: (.+)$' { $g = $Matches[1]; @($script:glyphs | Where-Object { $_.GuessName -eq $g -and -not $_.Reviewed }) }
        default { @($script:glyphs) }
    })
    Set-ListPictures $list
    $ui.GlyphList.ItemsSource = ConvertTo-ReviewList $list
    Set-ListKeys $ui.GlyphList $ui.ReviewKeys 'icons'
    Update-ReviewCount
    if ($ui.GlyphList.Items.Count -and -not $ui.GlyphList.SelectedItem) { $ui.GlyphList.SelectedIndex = 0 }
    Show-GlyphZoom
}
function Get-GlyphGuessName($g) { if ($g.Guess -eq '?') { 'not recognised' } elseif ($g.Guess -eq 'PlateMark') { 'Not a status' } else { $g.Guess } }
function Set-GlyphGuessText($it, $g) {
    # 'Trainer thinks: Heat (from your answers; Cold when recorded)' - the suggestion follows what has been learned.
    $it.GuessName = Get-GlyphGuessName $g
    $was = if ($g.PSObject.Properties['Recorded'] -and $g.Recorded -ne $g.Guess) { Get-GlyphGuessName ([pscustomobject]@{ Guess = $g.Recorded }) } else { '' }
    $it.GuessText = 'Trainer thinks: ' + $it.GuessName + $(if ($was) { ' (from your answers; ' + $was + ' when recorded)' } else { '' })
}
function Update-GlyphSuggestions([string]$bits = '', [string]$label = '') {
    # After an answer: icons it is now the nearest example for change their guess at once (owner: suggestions follow
    # the learned answers). Without bits: everything is matched again (after an answer was changed).
    $changed = @(Update-PantheonGlyphGuesses -Root $root -Glyphs $(if ($bits -and $script:openGlyphs) { $script:openGlyphs.ToArray() } else { $script:rawGlyphs }) -Bits $bits -Label $label)
    foreach ($g in $changed) {
        $it = $script:glyphById[[string]$g.Id]
        if (-not $it -or $it.Reviewed) { continue }
        Set-GlyphGuessText $it $g
        $it.Detail = ($it.Detail -replace '^\d+ of 256', ('{0} of 256' -f $g.Distance))
    }
    if ($changed.Count) { $ui.ReviewKeys.ToolTip = '{0} suggestions changed after your last answer' -f $changed.Count }
    return $changed.Count
}
$script:glyphFilesKey = ''; $script:iconDoubt = $null; $script:iconDoubtKey = ''; $script:screenDoubt = $null; $script:screenDoubtKey = ''
function Get-AnswersKey([string]$file) { $p = Join-Path $root $file; if (Test-Path -LiteralPath $p) { $fi = New-Object System.IO.FileInfo($p); return [string]$fi.Length + '@' + $fi.LastWriteTimeUtc.Ticks } else { return '' } }
function Get-GlyphFilesKey {
    # Which icon lists exist and how big they are: the icons are read again only when this changes.
    $k = New-Object System.Text.StringBuilder
    if (Test-Path -LiteralPath $root) { foreach ($d in @(Get-ChildItem -LiteralPath $root -Directory)) { $f = Join-Path $d.FullName 'glyphs.jsonl'; if (Test-Path -LiteralPath $f) { $fi = New-Object System.IO.FileInfo($f); [void]$k.Append($d.Name).Append(':').Append($fi.Length).Append('@').Append($fi.LastWriteTimeUtc.Ticks).Append('|') } } }
    # (Answers given here are kept in memory as they are made; bulk changes - Accept all, renaming categories - clear
    # $script:glyphFilesKey to force a full reload.)
    return $k.ToString()
}
function Import-Glyphs {
    # Save and continue with nothing new: the icons already loaded are kept (2026-11-22 audit: reading every
    # recording again took up to 16 s); only the list, queue and scores are refreshed.
    $key = Get-GlyphFilesKey
    if ($script:glyphsLoaded -and $script:rawGlyphs -and $key -eq $script:glyphFilesKey) {
        try { $script:queue = Get-PantheonReviewQueue -Glyphs $script:rawGlyphs -Run $script:benchRun } catch { }
        Request-Benchmark
        Show-Glyphs; Show-IconScore; Update-ReviewedSince
        return
    }
    $script:glyphFilesKey = $key
    $raw = Get-PantheonCaughtGlyphs -Root $root
    # Suggestions from everything learned so far (not as they were when recorded).
    try { [void](Update-PantheonGlyphGuesses -Root $root -Glyphs $raw) } catch { }
    $script:rawGlyphs = @($raw); $script:glyphById = @{}; $script:rawById = @{}
    $script:openGlyphs = New-Object System.Collections.Generic.List[object]
    foreach ($g in $script:rawGlyphs) { $script:rawById[[string]$g.Id] = $g; if (-not $g.Reviewed) { $script:openGlyphs.Add($g) } }
    $script:glyphDone = $script:rawGlyphs.Count - $script:openGlyphs.Count
    # The benchmark (saved to the score history when something changed) and the queue it gives.
    # The last benchmark at once (the queue and scores), a fresh one in the background (2026-11-22 audit).
    try { if (-not $script:benchRun) { $script:benchRun = Get-PantheonReadersLast -Root $root }; $script:queue = Get-PantheonReviewQueue -Glyphs $raw -Run $script:benchRun } catch { $script:queue = $null }
    Request-Benchmark
    $script:glyphs = @(foreach ($g in $raw) {
        $it = New-Object PantheonTrainer.ReviewItem
        $it.Id = $g.Id; $script:picturePaths[$g.Id] = $g.Image; Set-GlyphGuessText $it $g; $script:glyphById[[string]$g.Id] = $it
        $ci = if ($script:queue -and $script:queue.Info.ContainsKey([string]$g.Id)) { $script:queue.Info[[string]$g.Id] } else { $null }
        $it.Detail = '{0} of 256 cells differ - {1}{2}' -f $g.Distance, $g.Session, $(if ($ci -and $ci.Kind -and -not $g.Reviewed) { '; ' + (Format-ReviewConfidence $ci) } else { '' })
        $it.Options = [string[]]$statusOptions; $it.Chosen = $g.Chosen; $it.Bits = $g.Bits; $it.Reviewed = $g.Reviewed
        $it.State = $(if ($g.Reviewed) { 'Saved: ' + $g.Chosen } else { '' })
        $it
    })
    # Statuses first (alphabetical), then shapes it did not recognise, then the ones it thinks are not statuses.
    $script:glyphs = @($script:glyphs | Sort-Object @{ Expression = { if ($_.GuessName -eq 'not recognised') { 1 } elseif ($_.GuessName -eq 'Not a status') { 2 } else { 0 } } }, GuessName)
    $sel = [string]$ui.ReviewFilter.SelectedItem
    $opts = @('Helps most', 'Needs review (all)', 'Accepted without asking', 'Reverse review (answered, least sure first)', 'Not reviewed', 'All', 'Reviewed') + @($script:glyphs | Where-Object { -not $_.Reviewed } | ForEach-Object { $_.GuessName } | Sort-Object -Unique | ForEach-Object { 'Guess: ' + $_ })
    $ui.ReviewFilter.ItemsSource = $opts
    $ui.ReviewFilter.SelectedItem = $(if ($sel -and $opts -contains $sel) { $sel } else { 'Helps most' })
    Show-Glyphs
    Show-IconScore
    Update-ReviewedSince
    if (-not $script:session) { Update-Tasks }
    $script:glyphsLoaded = $true
}
function ConvertTo-ReviewList($items) {
    # The rows as the plain objects: PowerShell's wrapper around them hides their change notices from WPF, so a picked
    # answer did not show on its button until the list was rebuilt.
    $l = New-Object 'System.Collections.Generic.List[PantheonTrainer.ReviewItem]'
    foreach ($x in @($items)) { if ($x) { $l.Add([PantheonTrainer.ReviewItem]$x.psobject.BaseObject) } }
    return , $l
}
function Set-ListKeys($lb, $keysText, [string]$field) {
    # The numbers to type for each choice (owner: label the options with their numbers), and the first row picked, so
    # the keyboard works as soon as the list shows.
    $n = 0
    $parts = foreach ($g in (Get-PantheonChoiceGroups (Get-PantheonFieldChoices -Root $root -Field $field))) { $n++; '{0} {1}{2}' -f $n, $g.Head, $(if (@($g.Items).Count -gt 1) { ' >' } else { '' }) }
    $keysText.Text = 'Keys: ' + (@($parts) -join '    ') + '      Space = accept the guess    Enter = menu    arrows = move'
    if ($lb.Items.Count -and $lb.SelectedIndex -lt 0) {
        $lb.SelectedIndex = 0
        $lb.Dispatcher.BeginInvoke([action]({ $c = $lb.ItemContainerGenerator.ContainerFromIndex(0); if ($c) { [void]$c.Focus() } }.GetNewClosure()), [Windows.Threading.DispatcherPriority]::Loaded) | Out-Null
    }
}
function Set-ListPictures($items) {
    # Pictures are loaded only for the rows about to be shown (loading all 1,300 took 1.5 s).
    foreach ($x in @($items)) { if ($x -and -not $x.PicturePath -and $script:picturePaths.ContainsKey($x.Id)) { $x.PicturePath = [string]$script:picturePaths[$x.Id] } }
}
function Show-IconScore {
    # Fair: each recording's answered icons are matched without that recording's own shapes.
    $s = $null
    if ($script:benchRun -and $script:benchRun.PSObject.Properties['IconScore']) { $s = $script:benchRun.IconScore }
    if (-not $s) { $ui.ReviewScore.Text = 'Reading score: being worked out...'; return }
    if (-not $s.Icons) { $ui.ReviewScore.Text = 'Reading score: answer some icons first.'; return }
    $ui.ReviewScore.Text = 'Reading score on your answers (each recording tested on what was learned from the others): {0:P0} right with your answers, {1:P0} with the starting set alone ({2} icons, {3} recordings).' -f ($s.WithRight / $s.Icons), ($s.BaseRight / $s.Icons), $s.Icons, $s.Recordings
    if ($script:benchRun) {
        $k = @($script:benchRun.Fields | Where-Object { $_.Field -eq 'Status icons' -and $_.Kind })
        $at = @($k | Where-Object { $_.AtBaseline } | ForEach-Object { $_.Kind })
        $one = @($k | Where-Object { $_.Tested -and $_.Why -like 'answered in * recording*' } | ForEach-Object { '{0} ({1})' -f $_.Kind, $_.Recordings })
        $work = @($k | Where-Object { $_.CannotReach } | ForEach-Object { '{0} (at best {1:P0})' -f $_.Kind, $_.High })
        $few = @($k | Where-Object { $_.Tested -and -not $_.AtBaseline -and -not $_.CannotReach -and $_.Why -notlike 'answered in * recording*' } | ForEach-Object { if ($_.Needed -gt 0) { '{0} (about {1} more)' -f $_.Kind, $_.Needed } else { '{0} ({1})' -f $_.Kind, $_.Tested } })
        $ui.ReviewScore.Text += ' Learned (proven to {0:P0}; no more answers needed but spot checks): ' -f (Get-PantheonFieldTarget 'Status icons') + $(if ($at.Count) { $at -join ', ' } else { 'none yet' }) + '.'
        if ($one.Count) { $ui.ReviewScore.Text += ' Need answers in more recordings (recordings so far): ' + ($one -join ', ') + '.' }
        if ($few.Count) { $ui.ReviewScore.Text += ' Need more answers: ' + ($few -join ', ') + '.' }
        if ($work.Count) { $ui.ReviewScore.Text += ' The reader needs work (answers cannot get these to the target; asked last): ' + ($work -join ', ') + '.' }
    }
}
$ui.ReviewFilter.add_SelectionChanged({ if ($ui.ReviewFilter.SelectedItem) { Show-Glyphs } })
$ui.Tabs.add_SelectionChanged({
    param($sender, $e)
    if ($e.OriginalSource -ne $ui.Tabs) { return }
    if ($ui.Tabs.SelectedItem -eq $ui.ReviewTab -and -not $script:glyphsLoaded) { $ui.ReviewCount.Text = 'Loading...'; $window.Dispatcher.Invoke([action]{ }, [Windows.Threading.DispatcherPriority]::Background); Import-Glyphs }
})
$ui.ReloadGlyphs.add_Click({ Import-Glyphs })
$ui.ConfirmShown.add_Click({
    $todo = @($ui.GlyphList.ItemsSource | Where-Object { -not $_.Reviewed -and $_.GuessName -ne 'not recognised' })
    if (-not $todo.Count) { return }
    $answer = Show-TrainerQuestion ('Save the trainer''s guess as right for the {0} icons shown that you have not reviewed?' -f $todo.Count)
    if ($answer -ne 'Yes') { return }
    Save-PantheonGlyphReview -Root $root -Items @($todo | ForEach-Object { [pscustomobject]@{ Id = $_.Id; Label = $_.GuessName; Bits = $_.Bits } })
    $script:glyphFilesKey = ''; Import-Glyphs
})

# ---------- Screens (context watcher labels, plan 15 P3) ----------
function Get-ScreenOptions { [string[]](@(Get-PantheonScreenKinds -Root $root | ForEach-Object { $_ }) + @('Unsure')) }   # one entry per screen
$screenOptions = Get-ScreenOptions
$script:screens = @(); $script:screenQueue = $null
function Get-ScreenQueue($samples, $run) {
    # The moving threshold (owner): a screen picture is kept for review when its confidence (how often matches that
    # close were right) is at or below its guessed screen's threshold (how often the watcher is right on that screen,
    # at most 95%; screens not measured yet: always). The rest are accepted without asking (still listed), with a few
    # spot checks; a batch of 30 in time order.
    $cal = if ($run -and $run.PSObject.Properties['ScreenCalibration']) { $run.ScreenCalibration } else { $null }
    $open = @($samples | Where-Object { -not $_.Reviewed })
    $review = New-Object System.Collections.Generic.List[object]; $auto = New-Object System.Collections.Generic.List[object]; $info = @{}
    foreach ($x in $open) {
        $conf = if ($x.Guess) { Get-PantheonConfidence -Calibration $cal -Distance $x.Distance } else { 0.0 }
        $thr = Get-PantheonKindThreshold -Run $run -Field 'Context watcher (which screen)' -Kind $x.Guess
        $info[[string]$x.Id] = [pscustomobject]@{ Confidence = $conf; Threshold = $thr }
        if (-not $x.Guess -or (Test-PantheonNeedsReview -Confidence $conf -Threshold $thr)) { $review.Add($x) } else { $auto.Add($x) }
    }
    $ask = @($review | Sort-Object T)
    $spots = @(); if ($auto.Count) { $spots = @($auto | Get-Random -Count ([Math]::Min($auto.Count, [Math]::Max(1, [int][Math]::Floor($auto.Count / 20)))) -SetSeed 133) }
    $batch = @($ask | Select-Object -First ([Math]::Max(0, 30 - $spots.Count)))
    [pscustomobject]@{ Ask = $batch; Spot = $spots; Later = $ask.Count - $batch.Count; Skipped = $auto.Count - $spots.Count; Review = $ask; Auto = $auto.ToArray(); Info = $info }
}
function Show-Screens {
    $f = [string]$ui.ScreenFilter.SelectedItem
    $list = @(switch ($f) {
        'Helps most' { $byId = @{}; foreach ($x in $script:screens) { $byId[$x.Id] = $x }; $q = @(); if ($script:screenQueue) { $q = @(@($script:screenQueue.Ask) + @($script:screenQueue.Spot) | Where-Object { $_ }) }; @($q | ForEach-Object { $byId[[string]$_.Id] } | Where-Object { $_ -and -not $_.Reviewed }) }
        'Needs review (all)' { $byId = @{}; foreach ($x in $script:screens) { $byId[$x.Id] = $x }; $q = @(); if ($script:screenQueue) { $q = @($script:screenQueue.Review) }; @($q | ForEach-Object { $byId[[string]$_.Id] } | Where-Object { $_ -and -not $_.Reviewed }) }
        'Accepted without asking' { $byId = @{}; foreach ($x in $script:screens) { $byId[$x.Id] = $x }; $q = @(); if ($script:screenQueue) { $q = @($script:screenQueue.Auto) }; @($q | ForEach-Object { $byId[[string]$_.Id] } | Where-Object { $_ -and -not $_.Reviewed }) }
        'Reverse review (answered, least sure first)' {
            $ak = Get-AnswersKey 'screen-reviews.json'
            if (-not $script:screenDoubt -or $script:screenDoubtKey -ne $ak) {
                $ui.ScreenCount.Text = 'Reverse review: working out how sure each label is (in the background)...'
                Start-Background 'screen doubt' 'param($r) Get-PantheonAnswerDoubt -Root $r -Field screens' @($root) { param($d, $err) if ($d) { $script:screenDoubt = $d; $script:screenDoubtKey = Get-AnswersKey 'screen-reviews.json'; if ([string]$ui.ScreenFilter.SelectedItem -like 'Reverse review*') { Show-Screens } } }
                if (-not $script:screenDoubt) { $script:screenDoubt = @{} }
            }
            $d = $script:screenDoubt
            @($script:screens | Where-Object { $_.Reviewed -and $d.ContainsKey([string]$_.Id) } | Sort-Object { $d[[string]$_.Id].Sure }, T | ForEach-Object {
                $x = $d[[string]$_.Id]
                $_.Detail = 'Reverse review: from your other recordings the watcher says {0} (difference {1}){2}' -f $(if ($x.Got) { $x.Got } else { 'nothing' }), $x.Distance, $(if ($x.Right) { ', agreeing with your label' } else { ' - not your label' })
                $_ })
        }
        'Not labelled' { @($script:screens | Where-Object { -not $_.Reviewed }) }
        'Labelled' { @($script:screens | Where-Object { $_.Reviewed }) }
        'All' { @($script:screens) }
        default { if ($f -like 'Labelled as: *') { $lab = $f.Substring(13); @($script:screens | Where-Object { $_.Reviewed -and $_.Chosen -eq $lab }) } else { @($script:screens) } }
    })
    if ($f -in 'Helps most', 'Needs review (all)', 'Not labelled', 'Accepted without asking') {
        # One row per run of the same screen (the first picture); answering it labels the run.
        $seen = @{}
        $list = @($list | ForEach-Object { $rn = $script:runOf[$_.Id]; $key = if ($rn) { $rn.Id } else { $_.Id }; if (-not $seen.ContainsKey($key)) { $seen[$key] = $true; $rep = @($script:screens | Where-Object { $_.Id -eq $key })[0]; if ($rep -and -not $rep.Reviewed) { $rep } else { $_ } } })
    }
    Set-ListPictures $list
    $ui.ScreenList.ItemsSource = ConvertTo-ReviewList $list
    Set-ListKeys $ui.ScreenList $ui.ScreenKeys 'screens'
    $all = $script:screens.Count; $done = @($script:screens | Where-Object { $_.Reviewed }).Count
    $ui.ScreenCount.Text = '{0} screens kept, {1} labelled. Showing {2}.' -f $all, $done, $ui.ScreenList.Items.Count
    if ($script:screenQueue) { $ui.ScreenCount.Text += ' Helps most: this batch of {0}; {1} more later; {2} accepted without asking (see that view).' -f (@($script:screenQueue.Ask).Count + @($script:screenQueue.Spot).Count), $script:screenQueue.Later, $script:screenQueue.Skipped }
}
function Show-ScreenScore($run) {
    $f = if ($run) { @($run.Fields | Where-Object { $_.Field -like 'Context watcher*' -and -not $_.Kind })[0] } else { $null }
    if (-not $f -or -not $f.Tested) { $ui.ScreenScore.Text = 'Reading score: label some screens in two or more recordings first (each recording is tested on what the others taught).'; return }
    $k = @($run.Fields | Where-Object { $_.Field -like 'Context watcher*' -and $_.Kind })
    $at = @($k | Where-Object { $_.AtBaseline } | ForEach-Object { $_.Kind }); $need = @($k | Where-Object { -not $_.AtBaseline } | ForEach-Object { if ($_.CannotReach) { '{0} (reader needs work)' -f $_.Kind } elseif ($_.Why -like 'answered in * recording*') { '{0} ({1} recordings)' -f $_.Kind, $_.Recordings } elseif ($_.Needed -gt 0) { '{0} (about {1} more)' -f $_.Kind, $_.Needed } else { '{0} ({1})' -f $_.Kind, $_.Tested } })
    $visit = if ($f.PSObject.Properties['VisitScore'] -and $null -ne $f.VisitScore) { ' On a visit it has not seen (the picture, EE.log and the words on screen together): {0:P0}, right group {1:P0}.' -f $f.VisitScore, $f.VisitGroupScore } else { '' }
    $hintTxt = if ($null -ne $f.HintRight) { ' EE.log hints right {0:P0}.' -f $f.HintRight } else { '' }
    $ui.ScreenScore.Text = ('Reading score: {0:P0} of {1} labelled screens right (from other recordings), right group {2:P0}; sure {3} times, right {4:P0} of those.' -f $f.Score, $f.Tested, $(if ($null -ne $f.GroupScore) { $f.GroupScore } else { 0 }), $f.Confident, $f.ConfidentRight) +
        $visit + $hintTxt + (' At baseline: {0}. Needs more: {1}.' -f $(if ($at.Count) { $at -join ', ' } else { 'none yet' }), ($need -join ', '))
}
function Import-Screens {
    $script:screenOptions = Get-ScreenOptions
    try { [void](Add-PantheonReserveScreens -Root $root) } catch { }
    $raw = @(Get-PantheonScreenSamples -Root $root)
    # Suggestions from every labelled screen so far (not as they were when recorded).
    # Words on screen for pictures that have none yet (read once from the whole frame, about 0.4 s each; kept).
    # Words on screen: those read already now; pictures without words are read in the background (once, about 0.4 s
    # each), then the suggestions are worked out again.
    $script:screenWordMap = Get-PantheonScreenWordMap -Root $root -Samples $raw
    $todo = @($raw | Where-Object { -not $script:screenWordMap.ContainsKey([string]$_.Id) }).Count
    if ($todo) { Start-Background 'screen words' 'param($r) Update-PantheonScreenWords -Root $r -Max 400' @($root) { param($n, $err) if ($n -and $ui.Tabs.SelectedItem -eq $ui.ScreensTab) { Import-Screens } } }
    $script:screenModel = New-PantheonScreenModel -Samples $raw -Words $script:screenWordMap
    try { [void](Update-PantheonScreenGuesses -Samples $raw -Words $script:screenWordMap -Model $script:screenModel) } catch { }
    $script:screenRaw = $raw
    $run = $script:benchRun; if (-not $run) { try { $run = Get-PantheonReadersLast -Root $root; $script:benchRun = $run } catch { } }
    Request-Benchmark
    $script:screenQueue = Get-ScreenQueue $raw $run
    # Pre-filled answers: the watcher when sure, else EE.log (what your labels taught it), Combat when an enemy bar was
    # on screen; and runs of the same screen, answered once.
    try { [void](Update-PantheonEeLearned -Root $root -Samples $raw) } catch { }
    $eeMap = Get-PantheonEeScreens -Root $root; $ct = @{}; $guessOf = @{}; $fromOf = @{}
    $script:screenEe = $eeMap; $script:screenCt = $ct
    foreach ($x in $raw) {
        if (-not $ct.ContainsKey($x.Rec)) { $ct[$x.Rec] = Get-PantheonCombatTimes -Dir (Join-Path $root $x.Rec) }
        $gs = Get-PantheonScreenGuess -Sample $x -EeMap $eeMap -CombatTimes $ct[$x.Rec]; $guessOf[$x.Id] = $gs.Kind; $fromOf[$x.Id] = $gs.From
    }
    $script:runOf = @{}; $script:runMembers = @{}
    foreach ($r in (Get-PantheonScreenRuns -Samples $raw -GuessOf $guessOf)) { $script:runMembers[$r.Id] = @($r.Members); foreach ($m in $r.Members) { $script:runOf[$m] = $r } }
    $script:screens = @(foreach ($x in $raw) {
        $it = New-Object PantheonTrainer.ReviewItem
        $it.Id = $x.Id; $script:picturePaths[$x.Id] = $x.Image
        $gk = [string]$guessOf[$x.Id]
        $it.GuessName = $(if ($gk) { $gk } else { 'not known yet' })
        $it.GuessText = 'Trainer thinks: ' + $it.GuessName + $(if ($gk) { ' (' + $fromOf[$x.Id] + ')' } else { '' })
        $rn = $script:runOf[$x.Id]
        if (-not $x.Reviewed -and $rn -and @($rn.Members).Count -gt 1 -and $rn.Id -eq $x.Id) { $it.GuessText += ' - run of {0} pictures, {1}-{2}: one answer labels them all' -f @($rn.Members).Count, [DateTimeOffset]::FromUnixTimeMilliseconds($rn.T0).LocalDateTime.ToString('HH:mm:ss'), [DateTimeOffset]::FromUnixTimeMilliseconds($rn.T1).LocalDateTime.ToString('HH:mm:ss') }
        $ci = if ($script:screenQueue -and $script:screenQueue.Info.ContainsKey([string]$x.Id)) { $script:screenQueue.Info[[string]$x.Id] } else { $null }
        $it.Detail = '{0} - {1}{2}{3}{4}' -f [DateTimeOffset]::FromUnixTimeMilliseconds($x.T).LocalDateTime.ToString('MM-dd HH:mm:ss'), $x.Rec, $(if ($x.Hint) { '; EE.log says ' + $x.Hint } else { '' }), $(if ($x.Source -eq 'reserve') { '; from a kept whole frame' } else { '' }), $(if ($ci -and -not $x.Reviewed -and $x.Guess) { '; ' + (Format-ReviewConfidence $ci) } else { '' })
        $it.Options = $script:screenOptions; $it.Chosen = $(if ($x.Reviewed) { $x.Label } elseif ($gk) { $gk } else { $null }); $it.Reviewed = $x.Reviewed
        $it.State = $(if ($x.Reviewed) { 'Saved: ' + $x.Label } else { '' })
        $it | Add-Member -NotePropertyName T -NotePropertyValue $x.T -PassThru
    })
    $sel = [string]$ui.ScreenFilter.SelectedItem
    $opts = @('Helps most', 'Needs review (all)', 'Accepted without asking', 'Reverse review (answered, least sure first)', 'Not labelled', 'All', 'Labelled') + @($script:screens | Where-Object { $_.Reviewed } | ForEach-Object { $_.Chosen } | Sort-Object -Unique | ForEach-Object { 'Labelled as: ' + $_ })
    $ui.ScreenFilter.ItemsSource = $opts
    $ui.ScreenFilter.SelectedItem = $(if ($sel -and $opts -contains $sel) { $sel } else { 'Helps most' })
    Show-Screens; Show-ScreenScore $run
}
$ui.ScreenFilter.add_SelectionChanged({ if ($ui.ScreenFilter.SelectedItem) { Show-Screens } })
$ui.ScreensRefresh.add_Click({ Import-Screens })
$ui.ScreensRight.add_Click({
    $todo = @($ui.ScreenList.ItemsSource | Where-Object { -not $_.Reviewed -and $_.GuessName -ne 'not known yet' })
    if (-not $todo.Count) { return }
    $answer = Show-TrainerQuestion ('Save the trainer''s guess as right for the {0} screens shown that you have not labelled?' -f $todo.Count)
    if ($answer -ne 'Yes') { return }
    Save-PantheonScreenReview -Root $root -Items @($todo | ForEach-Object { [pscustomobject]@{ Id = $_.Id; Label = $_.GuessName } })
    Import-Screens
})
$ui.Tabs.add_SelectionChanged({
    param($sender, $e)
    if ($e.OriginalSource -ne $ui.Tabs) { return }
    if ($ui.Tabs.SelectedItem -eq $ui.ScreensTab -and -not $script:session) { Import-Screens }
})

# ---------- Pick menus (owner, 2026-11-21) ----------
# Every answer field opens a menu: like choices folded under their main one ('Arsenal >' holds Arsenal itself and its
# sub-screens), each numbered; type a number to jump to it (two digits typed quickly: 12), Space (or Enter) picks it or
# opens its group; 'New category...' adds the owner's own choice to that field and keeps it.
Add-Type -AssemblyName Microsoft.VisualBasic
$script:pick = $null; $script:pickDigits = ''; $script:pickDigitsAt = 0
function New-PickItem([int]$n, [string]$text, $tag) {
    $mi = New-Object Windows.Controls.MenuItem
    $mi.Header = '{0,2}   {1}' -f $n, $text; $mi.Tag = $tag; $mi.FontFamily = 'Segoe UI'
    return $mi
}
function Get-PickLevel {
    # The menu level the keyboard is in: the focused item's parent (the menu itself when nothing has focus yet).
    $f = [Windows.Input.Keyboard]::FocusedElement
    if ($f -is [Windows.Controls.MenuItem]) { $c = [Windows.Controls.ItemsControl]::ItemsControlFromItemContainer($f); if ($c) { return $c } }
    return $script:pick.Menu
}
function Invoke-PickKey($e) {
    $k = $e.Key
    $d = -1
    if ($k -ge [Windows.Input.Key]::D0 -and $k -le [Windows.Input.Key]::D9) { $d = [int]$k - [int][Windows.Input.Key]::D0 }
    elseif ($k -ge [Windows.Input.Key]::NumPad0 -and $k -le [Windows.Input.Key]::NumPad9) { $d = [int]$k - [int][Windows.Input.Key]::NumPad0 }
    if ($d -ge 0) {
        $now = [Environment]::TickCount
        if ($now - $script:pickDigitsAt -gt 900) { $script:pickDigits = '' }
        $script:pickDigits += [string]$d; $script:pickDigitsAt = $now
        $level = Get-PickLevel
        $items = @($level.Items | Where-Object { $_ -is [Windows.Controls.MenuItem] })
        $n = [int]$script:pickDigits
        if ($n -lt 1 -or $n -gt $items.Count) { $script:pickDigits = [string]$d; $n = $d }
        if ($n -ge 1 -and $n -le $items.Count) { [void]$items[$n - 1].Focus() }
        $e.Handled = $true; return
    }
    if ($k -eq [Windows.Input.Key]::Space -or $k -eq [Windows.Input.Key]::Enter) {
        $f = [Windows.Input.Keyboard]::FocusedElement
        if ($f -is [Windows.Controls.MenuItem]) {
            if ($f.IsCheckable) { $f.IsChecked = -not $f.IsChecked; $e.Handled = $true; return }
            if ($f.HasItems) { $f.IsSubmenuOpen = $true; $first = @($f.Items | Where-Object { $_ -is [Windows.Controls.MenuItem] })[0]; if ($first) { $f.Dispatcher.BeginInvoke([action]({ [void]$first.Focus() }.GetNewClosure()), [Windows.Threading.DispatcherPriority]::Input) | Out-Null } }
            elseif ($script:pick -and $script:pick.ContainsKey('Status')) { $f.RaiseEvent((New-Object Windows.RoutedEventArgs ([Windows.Controls.MenuItem]::ClickEvent))) }
            else { Complete-Pick ([string]$f.Tag) }
            $e.Handled = $true
        }
    }
}
function Show-PickMenu($button, [string]$field, $row, [int]$OpenGroup = 0) {
    $choices = Get-PantheonFieldChoices -Root $root -Field $field
    $current = [string]$button.Content
    $menu = New-Object Windows.Controls.ContextMenu
    $menu.PlacementTarget = $button; $menu.Placement = 'Bottom'; $menu.MaxHeight = 640
    $n = 0
    foreach ($g in (Get-PantheonChoiceGroups $choices)) {
        $n++
        if (@($g.Items).Count -eq 1) { $mi = New-PickItem $n $g.Head $g.Head; if ($g.Head -eq $current) { $mi.FontWeight = 'Bold' } }
        else {
            $mi = New-PickItem $n ($g.Head + '   >') $null
            $m = 0
            foreach ($c in $g.Items) {
                $m++
                $label = if ($c -eq $g.Head) { $c + '  (main)' } else { ($c.Substring($g.Head.Length)).TrimStart(':', ' ') }
                $sub = New-PickItem $m $label $c; if ($c -eq $current) { $sub.FontWeight = 'Bold'; $mi.FontWeight = 'Bold' }
                [void]$mi.Items.Add($sub)
            }
            [void]$mi.Items.Add((New-Object Windows.Controls.Separator))
            $m++; [void]$mi.Items.Add((New-PickItem $m ('New under ' + $g.Head + '...') ('__new__:' + $g.Head)))
            $mi.add_PreviewKeyDown({ param($sender, $e) Invoke-PickKey $e })
        }
        [void]$menu.Items.Add($mi)
    }
    [void]$menu.Items.Add((New-Object Windows.Controls.Separator))
    $n++; [void]$menu.Items.Add((New-PickItem $n 'New category...' '__new__'))
    # A new entry under any existing one, e.g. In a mission: Corpus hacking screen (owner).
    $n++; $under = New-PickItem $n 'New sub-category under   >' $null; $m = 0
    foreach ($g in (Get-PantheonChoiceGroups $choices)) { $m++; [void]$under.Items.Add((New-PickItem $m $g.Head ('__new__:' + $g.Head))) }
    $under.add_PreviewKeyDown({ param($sender, $e) Invoke-PickKey $e })
    [void]$menu.Items.Add($under)
    $menu.AddHandler([Windows.Controls.MenuItem]::ClickEvent, [Windows.RoutedEventHandler]{ param($sender, $e) $mi = $e.OriginalSource; if ($mi -is [Windows.Controls.MenuItem] -and -not $mi.HasItems -and $mi.Tag) { Complete-Pick ([string]$mi.Tag) } })
    $menu.add_PreviewKeyDown({ param($sender, $e) Invoke-PickKey $e })
    $menu.add_Opened({
        $items = @($script:pick.Menu.Items | Where-Object { $_ -is [Windows.Controls.MenuItem] })
        $og = $script:pick.OpenGroup
        if ($og -ge 1 -and $og -le $items.Count -and $items[$og - 1].HasItems) {
            $gi = $items[$og - 1]; [void]$gi.Focus(); $gi.IsSubmenuOpen = $true
            $first = @($gi.Items | Where-Object { $_ -is [Windows.Controls.MenuItem] })[0]
            if ($first) { $gi.Dispatcher.BeginInvoke([action]({ [void]$first.Focus() }.GetNewClosure()), [Windows.Threading.DispatcherPriority]::Input) | Out-Null }
        } elseif ($items.Count) { [void]$items[0].Focus() }
    })
    $script:pick = @{ Menu = $menu; Field = $field; Row = $row; Button = $button; OpenGroup = $OpenGroup; Next = $null }; $script:pickDigits = ''
    $menu.IsOpen = $true
}
function Show-StatusMenu($button, $row) {
    # Which statuses a hit carried (owner: more than one): tick them; the menu stays open until you click away or
    # press Esc. Numbers jump, Space ticks. 'No status' clears; New category... adds your own.
    $menu = New-Object Windows.Controls.ContextMenu
    $menu.PlacementTarget = $button; $menu.Placement = 'Bottom'; $menu.MaxHeight = 640
    $have = @($row.Statuses)
    $n = 0
    foreach ($c in (Get-PantheonFieldChoices -Root $root -Field 'numberStatuses')) {
        $n++; $mi = New-PickItem $n $c $c; $mi.IsCheckable = $true; $mi.StaysOpenOnClick = $true; $mi.IsChecked = ($have -contains $c)
        [void]$menu.Items.Add($mi)
    }
    [void]$menu.Items.Add((New-Object Windows.Controls.Separator))
    $n++; $clear = New-PickItem $n 'No status' '__none__'; $clear.StaysOpenOnClick = $true; [void]$menu.Items.Add($clear)
    $n++; [void]$menu.Items.Add((New-PickItem $n 'New category...' '__new__'))
    $menu.AddHandler([Windows.Controls.MenuItem]::ClickEvent, [Windows.RoutedEventHandler]{
        param($sender, $e)
        $mi = $e.OriginalSource
        if ($mi -isnot [Windows.Controls.MenuItem]) { return }
        if ($mi.Tag -eq '__none__') { foreach ($x in $script:pick.Menu.Items) { if ($x -is [Windows.Controls.MenuItem] -and $x.IsCheckable) { $x.IsChecked = $false } } }
        elseif ($mi.Tag -eq '__new__') {
            $keep = @($script:pick.Menu.Items | Where-Object { $_ -is [Windows.Controls.MenuItem] -and $_.IsCheckable -and $_.IsChecked } | ForEach-Object { [string]$_.Tag })
            $script:pick.Done = $true; $script:pick.Menu.IsOpen = $false
            $script:pick.Row.Statuses = [string[]]$keep; $script:pick.Row.Status = $keep.Count -gt 0
            $name = Read-TrainerText 'A status that is not in the list (it is kept for every box).' 'Pantheon trainer - new status'
            if ($name.Trim()) { [void](Add-PantheonCustomCategory -Root $root -Field 'numberStatuses' -Name $name); $r = $script:pick.Row; $r.Status = $true; $r.Statuses = [string[]](@($r.Statuses) + ($name -replace '\s+', ' ').Trim() | Where-Object { $_ } | Select-Object -Unique); $ui.AuditItems.Items.Refresh() }
        }
    })
    $menu.add_Closed({
        $p = $script:pick
        if (-not $p -or -not $p.ContainsKey('Status') -or $p.ContainsKey('Done')) { $ui.AuditItems.Items.Refresh(); return }
        if ($p.Menu.Items.Count) {
            $ticked = @($p.Menu.Items | Where-Object { $_ -is [Windows.Controls.MenuItem] -and $_.IsCheckable -and $_.IsChecked } | ForEach-Object { [string]$_.Tag })
            $p.Row.Statuses = [string[]]$ticked; $p.Row.Status = $ticked.Count -gt 0
        }
        $ui.AuditItems.Items.Refresh()
    })
    $menu.add_PreviewKeyDown({ param($sender, $e) Invoke-PickKey $e })
    $menu.add_Opened({ $first = @($script:pick.Menu.Items | Where-Object { $_ -is [Windows.Controls.MenuItem] })[0]; if ($first) { [void]$first.Focus() } })
    $script:pick = @{ Menu = $menu; Field = 'numberStatuses'; Row = $row; Button = $button; OpenGroup = 0; Next = $null; Status = $true }; $script:pickDigits = ''
    $menu.IsOpen = $true
}
function Complete-Pick([string]$value) {
    $p = $script:pick
    if (-not $p) { return }
    $p.Menu.IsOpen = $false
    if ($value -like '__new__*') {
        $parent = if ($value -like '__new__:*') { $value.Substring(8) } else { '' }
        $what = switch ($p.Field) { 'icons' { 'status icons' } 'screens' { 'screens' } 'sampleScreen' { 'screens' } 'numberAreas' { 'Is it' } 'numberKinds' { 'Kind' } 'textAreas' { 'text: Is it' } 'textKinds' { 'text: Kind' } 'boxWhat' { 'What it is' } 'textRoles' { 'UI text role' } }
        $prompt = if ($parent) { 'A new entry under "{0}" ({1}), e.g. Corpus hacking screen. It is saved as "{0}: <name>".' -f $parent, $what } else { 'A new category for this field ({0}). For a sub-choice use "Main: sub" (e.g. Codex: Enemies).' -f $what }
        $name = Read-TrainerText $prompt 'Pantheon trainer - new category'
        if (-not $name.Trim()) { return }
        $name = ($name -replace '\s+', ' ').Trim()
        if ($parent) { $name = $parent + ': ' + $name }
        [void](Add-PantheonCustomCategory -Root $root -Field $p.Field -Name $name)
        $value = $name
    }
    Set-RowAnswer $p.Field $p.Row $value
    if ($p.Field -in 'icons', 'screens' -and $p.ContainsKey('Next') -and $p.Next) { Move-ReviewNext $p.Next } else { [void]$p.Button.Focus() }
}
function Set-RowAnswer([string]$field, $r, [string]$value) {
    switch ($field) {
        'icons' {
            $was = if ($r.Reviewed) { $r.Chosen } else { $null }
            if (-not $r.Reviewed) { $script:glyphDone++ }
            Save-PantheonGlyphReview -Root $root -Id $r.Id -Label $value -Bits $r.Bits; $r.Chosen = $value; $r.Reviewed = $true; $r.State = 'Saved: ' + $value; $script:reviewedSince++; Update-ReviewCount; if (-not $script:session) { Update-Tasks }
            # The other suggestions learn from this answer at once (a changed answer: all are matched again).
            $g = $(if ($script:rawById) { $script:rawById[[string]$r.Id] } else { $null })
            if ($g) { $g.Reviewed = $true; $g.Chosen = $value; if ($script:openGlyphs) { [void]$script:openGlyphs.Remove($g) } }
            try { $n = if ($was -and $was -ne $value) { Update-GlyphSuggestions } else { Update-GlyphSuggestions $r.Bits $value }; if ($n) { $r.State = 'Saved: {0} - {1} other suggestions changed' -f $value, $n } } catch { }
        }
        'screens' {
            # A run of the same screen is labelled with one answer.
            $ids = @($r.Id); if ($script:runMembers -and $script:runMembers.ContainsKey($r.Id)) { $ids = @($script:runMembers[$r.Id]) }
            Save-PantheonScreenReview -Root $root -Items @($ids | ForEach-Object { [pscustomobject]@{ Id = $_; Label = $value } })
            foreach ($x in @($script:screens | Where-Object { $ids -contains $_.Id })) { $x.Chosen = $value; $x.Reviewed = $true; $x.State = 'Saved: ' + $value }
            if ($ids.Count -gt 1) { $r.State = 'Saved: {0} ({1} pictures)' -f $value, $ids.Count }
            # The other screens learn from this label at once: pictures now nearest to it take it as their suggestion.
            try {
                $new = @($script:screenRaw | Where-Object { $ids -contains $_.Id })
                foreach ($x in $new) { $x.Reviewed = $true; $x.Label = $value }
                $wm = $(if ($script:screenWordMap) { $script:screenWordMap } else { @{} })
                if ($script:screenModel) { foreach ($x in $new) { Add-PantheonScreenModelSample -Model $script:screenModel -Sample $x -Label $value -Words $(if ($wm.ContainsKey([string]$x.Id)) { [string[]]$wm[[string]$x.Id] } else { [string[]]@() }) } }
                $changed = @(Update-PantheonScreenGuesses -Samples $script:screenRaw -Words $wm -Model $script:screenModel)
                $n = 0
                foreach ($x in $changed) {
                    $it = @($script:screens | Where-Object { $_.Id -eq $x.Id })[0]
                    if (-not $it -or $it.Reviewed) { continue }
                    if (-not $script:screenCt.ContainsKey($x.Rec)) { $script:screenCt[$x.Rec] = Get-PantheonCombatTimes -Dir (Join-Path $root $x.Rec) }
                    $gs = Get-PantheonScreenGuess -Sample $x -EeMap $script:screenEe -CombatTimes $script:screenCt[$x.Rec]
                    if ($gs.Kind -and $gs.Kind -ne $it.GuessName) { $it.GuessName = $gs.Kind; $it.GuessText = 'Trainer thinks: ' + $gs.Kind + ' (' + $gs.From + ', from your labels)'; $it.Chosen = $gs.Kind; $n++ }
                }
                if ($n) { $r.State = 'Saved: {0} - {1} other suggestions changed' -f $value, $n }
            } catch { }
        }
        'numberAreas' { $r.Area = $value; $ui.AuditItems.Items.Refresh() }
        'numberKinds' { foreach ($x in (Get-AuditTargets $r)) { $x.Kind = $value }; $ui.AuditItems.Items.Refresh() }
        'textAreas' { $r.Area = $value; $ui.AuditItems.Items.Refresh() }
        'textKinds' { $r.Kind = $value; $ui.AuditItems.Items.Refresh() }
        'boxWhat' {
            # What the box is (owner: one list for every box); the second field follows: a hit's kind or a text role.
            foreach ($x in (Get-AuditTargets $r)) {
                $wasDmg = $x.Area -like 'Damage number*'; $wasTxt = $x.Area -like 'UI text*'
                $x.Area = $value
                if ($value -like 'Damage number*') { if (-not $wasDmg -or -not $x.Kind) { $x.Kind = 'Normal (white)' } }
                elseif ($value -like 'UI text*') { if (-not $wasTxt -or -not $x.Kind) { $x.Kind = $(if ($x.ValueText -match '\p{L}') { 'Label' } else { 'Stat value' }) } }
                else { $x.Kind = '' }
            }
            $ui.AuditItems.Items.Refresh()
        }
        'textRoles' { foreach ($x in (Get-AuditTargets $r)) { $x.Kind = $value }; $ui.AuditItems.Items.Refresh() }
        'sampleScreen' {
            # Which screen the OCR audit picture is (saved at once).
            $smp = $script:auditSample
            if ($smp) { Save-PantheonSampleScreen -Root $root -Id $smp.Id -Screen $value; $smp.Screen = $value; $script:textLearned = $null; $ui.AuditScreen.Content = $value; if ($ui.AuditSamples.SelectedItem) { $ui.AuditSamples.SelectedItem.Label = Get-AuditEntryLabel $smp; $ui.AuditSamples.Items.Refresh() } }
        }
    }
}
function Move-ReviewNext($lb) {
    # The next row of the list, selected and focused (keyboard review).
    $i = $lb.SelectedIndex
    if ($i + 1 -lt $lb.Items.Count) { $lb.SelectedIndex = $i + 1 }
    if ($lb.SelectedItem) { $lb.ScrollIntoView($lb.SelectedItem) }
    $lb.Dispatcher.BeginInvoke([action]({ $c = $lb.ItemContainerGenerator.ContainerFromIndex($lb.SelectedIndex); if ($c) { [void]$c.Focus() } }.GetNewClosure()), [Windows.Threading.DispatcherPriority]::Input) | Out-Null
}
function Invoke-ListKey($lb, [string]$field, $e) {
    # Keyboard review (owner): on a row, a number picks that top-level choice (a group opens its menu), Space accepts the
    # trainer's guess, Enter opens the menu; answering moves to the next row.
    if ($e.OriginalSource -is [Windows.Controls.TextBox]) { return }
    if (-not $lb.SelectedItem -and $lb.Items.Count) { $lb.SelectedIndex = 0 }
    $row = $lb.SelectedItem
    if (-not $row) { return }
    $k = $e.Key; $d = -1
    if ($k -ge [Windows.Input.Key]::D0 -and $k -le [Windows.Input.Key]::D9) { $d = [int]$k - [int][Windows.Input.Key]::D0 }
    elseif ($k -ge [Windows.Input.Key]::NumPad0 -and $k -le [Windows.Input.Key]::NumPad9) { $d = [int]$k - [int][Windows.Input.Key]::NumPad0 }
    $c = $lb.ItemContainerGenerator.ContainerFromItem($row)
    $btn = if ($c) { Find-PickButton $c } else { $null }
    if ($d -ge 0) {
        $now = [Environment]::TickCount
        if ($now - $script:listDigitsAt -gt 900) { $script:listDigits = '' }
        $script:listDigits += [string]$d; $script:listDigitsAt = $now
        $groups = Get-PantheonChoiceGroups (Get-PantheonFieldChoices -Root $root -Field $field)
        $n = [int]$script:listDigits
        if ($n -lt 1 -or $n -gt $groups.Count) { $script:listDigits = [string]$d; $n = $d }
        $e.Handled = $true
        if ($n -lt 1 -or $n -gt $groups.Count) { return }
        # A two-digit number may still be coming: wait for the second digit before picking.
        if ($script:listDigits.Length -eq 1 -and $groups.Count -ge 10 -and $n -le [Math]::Floor($groups.Count / 10)) {
            $script:listPending = @{ Lb = $lb; Field = $field; Row = $row; Btn = $btn; At = $now }; $listTimer.Stop(); $listTimer.Start(); return
        }
        $listTimer.Stop(); $script:listPending = $null; Invoke-ListPick $lb $field $row $btn $groups[$n - 1] $n
        return
    }
    if ($k -eq [Windows.Input.Key]::Space) {
        $g = if ($field -eq 'icons') { $(if ($row.Chosen) { $row.Chosen } elseif ($row.GuessName -and $row.GuessName -ne 'not recognised') { $row.GuessName } else { '' }) } else { $(if ($row.Chosen) { $row.Chosen } else { '' }) }
        if ($g) { Set-RowAnswer $field $row $g; Move-ReviewNext $lb }
        $e.Handled = $true; return
    }
    if ($k -eq [Windows.Input.Key]::Enter -and $btn) { Show-PickMenu $btn $field $row; $script:pick.Next = $lb; $e.Handled = $true }
}
function Invoke-ListPick($lb, [string]$field, $row, $btn, $group, [int]$n) {
    if (@($group.Items).Count -eq 1) { Set-RowAnswer $field $row $group.Head; Move-ReviewNext $lb; return }
    if ($btn) { Show-PickMenu $btn $field $row -OpenGroup $n; $script:pick.Next = $lb }
}
function Find-PickButton($el) {
    # The pick button inside a list row.
    $q = New-Object System.Collections.Generic.Queue[object]; $q.Enqueue($el)
    while ($q.Count) {
        $x = $q.Dequeue()
        if ($x -is [Windows.Controls.Button] -and [string]$x.Tag -like 'pick-*') { return $x }
        $nC = [Windows.Media.VisualTreeHelper]::GetChildrenCount($x)
        for ($i = 0; $i -lt $nC; $i++) { $q.Enqueue([Windows.Media.VisualTreeHelper]::GetChild($x, $i)) }
    }
    return $null
}
$script:listDigits = ''; $script:listDigitsAt = 0; $script:listPending = $null
$listTimer = New-Object Windows.Threading.DispatcherTimer
$listTimer.Interval = [TimeSpan]::FromMilliseconds(700)
$listTimer.add_Tick({
    $listTimer.Stop()
    $p = $script:listPending; $script:listPending = $null
    if (-not $p) { return }
    $groups = Get-PantheonChoiceGroups (Get-PantheonFieldChoices -Root $root -Field $p.Field)
    $n = [int]$script:listDigits; $script:listDigits = ''
    if ($n -ge 1 -and $n -le $groups.Count) { Invoke-ListPick $p.Lb $p.Field $p.Row $p.Btn $groups[$n - 1] $n }
})
$ui.GlyphList.add_PreviewKeyDown({ param($sender, $e) Invoke-ListKey $ui.GlyphList 'icons' $e })
$ui.ScreenList.add_PreviewKeyDown({ param($sender, $e) Invoke-ListKey $ui.ScreenList 'screens' $e })
$ui.AuditScreen.add_Click({ if ($script:auditSample) { Show-PickMenu $ui.AuditScreen 'sampleScreen' ([pscustomobject]@{ Id = $script:auditSample.Id }) } })
foreach ($lb in $ui.GlyphList, $ui.ScreenList, $ui.AuditItems) {
    $lb.AddHandler([Windows.Controls.Primitives.ButtonBase]::ClickEvent, [Windows.RoutedEventHandler]{
        param($sender, $e)
        $b = $e.OriginalSource
        if ($b -isnot [Windows.Controls.Button] -or [string]$b.Tag -notlike 'pick-*') { return }
        $e.Handled = $true
        if ([string]$b.Tag -eq 'pick-numberStatuses') { $ui.AuditItems.SelectedItem = $b.DataContext; Show-StatusMenu $b $b.DataContext; return }
        if ($sender -eq $ui.AuditItems -and -not $ui.AuditItems.SelectedItems.Contains($b.DataContext)) { $ui.AuditItems.SelectedItem = $b.DataContext }
        Show-PickMenu $b ([string]$b.Tag).Substring(5) $b.DataContext
        if ($sender -ne $ui.AuditItems) { $sender.SelectedItem = $b.DataContext; $script:pick.Next = $sender }
    })
}

# ---------- OCR audit (was DPS audit; owner 2026-11-22) ----------
if (-not ('PantheonTrainer.AuditRow' -as [type])) {
    Add-Type -ReferencedAssemblies WindowsBase, PresentationCore, System.Xaml -TypeDefinition @'
namespace PantheonTrainer {
    // One damage number in the DPS audit: what the trainer found, and the owner's answer (two-way bound).
    public class AuditRow {
        public string Id { get; set; }
        public string Index { get; set; }
        public string Swatch { get; set; }
        public System.Windows.Media.ImageSource Picture { get; set; }
        public string Reading { get; set; }
        public string[] Areas { get; set; }
        public string Area { get; set; }
        public string ValueText { get; set; }
        public string[] Kinds { get; set; }
        public string Kind { get; set; }
        public bool Status { get; set; }
        public string[] Statuses { get; set; }
        public string StatusText { get { return (Statuses == null || Statuses.Length == 0) ? (Status ? "Some status" : "No status") : string.Join(", ", Statuses); } }
        public int X { get; set; }
        public int Y { get; set; }
        public int W { get; set; }
        public int H { get; set; }
        public string Origin { get; set; }   // trainer, redrawn, owner (a box the owner drew)
        public string Mode { get; set; }     // number (damage-number picture) or text (text picture)
        // One answer list for every box (Area holds what the box is): a hit's kind and statuses for a damage number,
        // a role for UI text, nothing more for an icon or noise.
        public string AreaTag { get { return "pick-boxWhat"; } }
        bool Dmg { get { return Area != null && Area.StartsWith("Damage number"); } }
        bool Txt { get { return Area != null && Area.StartsWith("UI text"); } }
        public string KindTag { get { return Dmg ? "pick-numberKinds" : (Txt ? "pick-textRoles" : ""); } }
        public string KindVisibility { get { return (Dmg || Txt) ? "Visible" : "Collapsed"; } }
        public string StatusVisibility { get { return Dmg ? "Visible" : "Collapsed"; } }
    }
    public class AuditEntry {
        public string Label { get; set; }
        public object Data { get; set; }
    }
}
'@
}
$auditChoices = Get-PantheonNumberChoices
$script:auditSamples = @(); $script:auditDir = ''; $script:auditExport = $null; $script:auditSample = $null; $script:auditHidden = 0
$auditColour = @{ counted = '#7FC97F'; same = '#6FA8DC'; dropped = '#E0A040'; other = '#8A8499'; wrong = '#E06060'; added = '#C080FF'; text = '#D9A336' }
$script:auditSrc = $null; $script:auditK = 1.0; $script:auditRemoved = New-Object System.Collections.Generic.List[string]; $script:auditDeleted = New-Object System.Collections.Generic.List[string]; $script:auditDeletedMode = @{}; $script:textLearned = $null; $script:numTemplates = $null; $script:auditDrag = $null; $script:auditFitFor = $null
function ConvertTo-AuditImage([System.Drawing.Bitmap]$b) {
    $ms = New-Object System.IO.MemoryStream
    $b.Save($ms, [System.Drawing.Imaging.ImageFormat]::Png); $ms.Position = 0
    $bi = New-Object Windows.Media.Imaging.BitmapImage
    $bi.BeginInit(); $bi.StreamSource = $ms; $bi.CacheOption = 'OnLoad'; $bi.EndInit(); $bi.Freeze(); $ms.Dispose()
    return $bi
}
function Read-AuditBitmap([string]$path) {
    # A copy of the picture, so the file is not kept open.
    $ms = New-Object System.IO.MemoryStream(, [System.IO.File]::ReadAllBytes($path))
    $img = [System.Drawing.Image]::FromStream($ms); $b = New-Object System.Drawing.Bitmap($img); $img.Dispose(); $ms.Dispose()
    return $b
}
function Get-AuditState($it) {
    $rv = $it.Review
    if ($rv -and $rv.area -in 'Several numbers', 'Part of a number', 'Not a number', 'Not damage', 'Not text', 'Part of the text', 'Several pieces of text') { return 'wrong' }
    if ($it.Why -eq 'added by you') { return 'added' }
    if ($it.Why -eq 'read by OCR') { return 'text' }
    if ($it.Why -eq 'counted') { return 'counted' }
    if ($it.Why -eq 'same hit as before') { return 'same' }
    if ($it.Why -like 'not sampled*' -or $it.Why -eq 'overlaps another number') { return 'other' }
    return 'dropped'
}
function Format-AuditValue([double]$v) { if ($v -lt 0) { '' } elseif ($v -ge 1000000) { '{0:0.##}M' -f ($v / 1000000) } elseif ($v -ge 1000) { '{0:0.##}K' -f ($v / 1000) } else { '{0:0}' -f $v } }
function Get-AuditScreen($smp) { if ($smp.Screen) { $smp.Screen } elseif ($smp.PSObject.Properties['Suggested'] -and $smp.Suggested) { $smp.Suggested } else { $smp.Context } }
function Test-AuditCombat($smp) {
    # Routing (owner): damage-number boxes are damage numbers only on combat screens; on other screens the number
    # finder's boxes are UI text. A picture with no screen known (older recordings) counts as combat.
    if ($smp.Type -eq 'text') { return $false }
    $sc = Get-AuditScreen $smp
    if (-not $sc) { return $true }
    return [bool](Test-PantheonCombatScreen $sc)
}
function Get-AuditTargets($r) {
    # The rows an answer goes to: every selected row when the answered row is one of several selected, else that row.
    $sel = @($ui.AuditItems.SelectedItems)
    if ($sel.Count -gt 1 -and $sel -contains $r) { return $sel }
    return @($r)
}
function Get-AuditEntryLabel($smp) {
    $n = $smp.Items.Count
    $what = if ($smp.Type -eq 'text') { '{0} lines of text' -f $n } elseif (-not (Test-AuditCombat $smp)) { '{0} boxes of UI text' -f $n } else { '{0} numbers, {1} counted' -f $n, @($smp.Items | Where-Object { $_.Counted }).Count }
    $scr = if ($smp.Screen) { $smp.Screen } elseif ($smp.Context) { $smp.Context + '?' } else { '' }
    '{0}  {1}{2}{3}' -f ([DateTimeOffset]::FromUnixTimeMilliseconds($smp.T).LocalDateTime.ToString('HH:mm:ss.f')), $what, $(if ($scr) { ' - ' + $scr } else { '' }), $(if ($smp.Reviewed) { '  - answered' } else { '' })
}
$script:dpsDir = ''; $script:dpsSamples = @(); $script:dpsHidden = 0
function Show-AuditDps {
    # The DPS tab (owner: DPS apart from the OCR audit): combat pictures only.
    if (-not $script:dpsDir) { $ui.AuditDps.Text = 'No recording chosen.'; $ui.AuditDetail.Text = ''; return }
    if (-not $script:dpsSamples.Count) {
        $ui.AuditDps.Text = 'No damage numbers from combat in this recording yet.'
        $ui.AuditDetail.Text = 'Recordings made from now on save them as they go. For an older one, open the OCR audit and press Scan this recording for damage numbers.'
        return
    }
    $a = Get-PantheonAuditedDps -Dir $script:dpsDir -Samples $script:dpsSamples
    if ($a.FireRate -gt 0) {
        $ui.AuditDps.Text = 'DPS - trainer: {0:N0} ({1} hits, average {2:N0});  with your answers: {3:N0} ({4} hits, average {5:N0})' -f $a.TrainerDps, $a.TrainerHits, $a.TrainerAvg, $a.AuditedDps, $a.AuditedHits, $a.AuditedAvg
        $rateText = '{0}{1:N1} shots a second ({2}), multishot {3}. ' -f $(if ($a.Weapon) { $a.Weapon + ': ' } else { '' }), $a.FireRate, $a.RateFrom, $a.Multishot
    } else {
        $ui.AuditDps.Text = 'Average hit - trainer: {0:N0} ({1} hits); with your answers: {2:N0} ({3} hits).' -f $a.TrainerAvg, $a.TrainerHits, $a.AuditedAvg, $a.AuditedHits
        $rateText = 'No fire rate for this recording (weapon HUD not read), so no DPS. '
    }
    $ocr = if ($a.OcrChecked) { 'Reading right on {0} of {1} numbers you checked ({2:P0}); ' -f $a.OcrAgreed, $a.OcrChecked, ($a.OcrAgreed / $a.OcrChecked) } else { '' }
    $ui.AuditDetail.Text = $rateText + ('{0} of {1} boxes answered in {2} pictures. ' -f $a.Answered, $a.Numbers, $a.Samples) + $ocr + ('{0} it could not read; {1} not one number; {2} missed by the finder (boxes you drew).' -f $a.OcrMissed, $a.WrongAreas, $a.FinderMissed) + $(if ($script:dpsHidden) { ' {0} pictures from menus or other screens are left out (only combat counts).' -f $script:dpsHidden } else { '' })
}
function Get-AuditRecordingEntries {
    $recs = @()
    if (Test-Path -LiteralPath $root) {
        $recs = @(foreach ($d in @(Get-ChildItem -LiteralPath $root -Directory | Where-Object { $_.Name -match '^\d{8}-\d{6}$' } | Sort-Object Name -Descending)) {
            $np = Join-Path $d.FullName 'numbers.jsonl'; $tp = Join-Path $d.FullName 'text.jsonl'
            $n = if (Test-Path -LiteralPath $np) { @([System.IO.File]::ReadLines($np) | Where-Object { $_ }).Count } else { 0 }
            $t = if (Test-Path -LiteralPath $tp) { @([System.IO.File]::ReadLines($tp) | Where-Object { $_ }).Count } else { 0 }
            $e = New-Object PantheonTrainer.AuditEntry; $e.Data = $d.FullName
            $e.Label = '{0} - {1}' -f $d.Name, $(if ($n -or $t) { '{0} number, {1} text pictures' -f $n, $t } else { 'nothing scanned yet' })
            $e
        })
    }
    return , $recs
}
function Import-DpsRecordings {
    $sel = if ($ui.DpsRec.SelectedItem) { $ui.DpsRec.SelectedItem.Data } else { '' }
    $recs = Get-AuditRecordingEntries
    $ui.DpsRec.ItemsSource = $recs
    $pick = @(@($recs | Where-Object { $_.Data -eq $sel }) + @($recs | Where-Object { $_.Label -notlike '*0 number*' -and $_.Label -notlike '*nothing*' }) + @($recs))
    if ($pick.Count) { $ui.DpsRec.SelectedItem = $pick[0] } else { $script:dpsDir = ''; Show-AuditDps }
}
function Open-DpsRecording([string]$dir) {
    $script:dpsDir = $dir
    $all = @(Get-PantheonNumberSamples -Dir $dir -Reviews (Get-PantheonNumberReviews -Root $root))
    # Only pictures taken in combat (owner); older recordings without screen information count everything.
    $known = @($all | Where-Object { $_.Context })
    $script:dpsHidden = 0
    if ($known.Count) { $script:dpsSamples = @($all | Where-Object { Test-PantheonCombatScreen $_.Context }); $script:dpsHidden = $all.Count - $script:dpsSamples.Count } else { $script:dpsSamples = $all }
    Show-AuditDps
}
$ui.DpsRec.add_SelectionChanged({ if ($ui.DpsRec.SelectedItem) { Open-DpsRecording $ui.DpsRec.SelectedItem.Data } })
$ui.Tabs.add_SelectionChanged({
    param($sender, $e)
    if ($e.OriginalSource -ne $ui.Tabs) { return }
    if ($ui.Tabs.SelectedItem -eq $ui.DpsTab) { Import-DpsRecordings }
})
function Show-NumberScore {
    # Worked out in the background (it re-reads the pictures), shown when done.
    if (-not $ui.AuditScore.Text) { $ui.AuditScore.Text = 'Reading score: being worked out...' }
    Start-Background 'number score' 'param($r) [pscustomobject]@{ N = (Measure-PantheonNumberScore -Root $r); T = $(try { Measure-PantheonTextScore -Root $r } catch { $null }) }' @($root) { param($res, $err) if ($err -or -not $res) { $ui.AuditScore.Text = 'Score not available: ' + $err } else { Show-NumberScoreText $res.N $res.T } }
}
function Show-NumberScoreText($s, $ts) {
    $textLine = if ($ts -and $ts.Boxes) { ' Text: OCR read {0} of {1} text boxes right ({2:P0}); {3} missed (boxes you drew). By screen: {4}.' -f $ts.Right, $ts.Boxes, ($ts.Right / $ts.Boxes), $ts.Missed, ((@($ts.ByScreen | Select-Object -First 8) | ForEach-Object { '{0} {1} of {2}' -f $_.Screen, $_.Right, $_.Boxes }) -join ', ') } else { ' Text: no answers yet (scan a recording for text).' }
    if (-not $s.Boxes) { $ui.AuditScore.Text = 'Reading score: answer some pictures first. Each answer that gives a number also teaches the trainer its digit shapes, used from the next recording or Find numbers.' + $textLine; return }
    $t = 'Reading score on your answers: boxes that were one number {0} of {1}; kind right {2} of {3}; numbers read right by OCR {4} of {5}' -f $s.BoxesRight, $s.Boxes, $s.KindsRight, $s.Kinds, $s.OcrRight, $s.Numbers
    if ($s.Recordings -ge 2) { $t += ', by learned shapes {0} (of {1} it could read), both together {2}' -f $s.ShapesRight, $s.ShapesRead, $s.BothRight }
    else { $t += '. Learned shapes are scored once two recordings have answers (each is tested on what the other taught)' }
    $ui.AuditScore.Text = 'Numbers: ' + $t.Substring(0, 1).ToLower() + $t.Substring(1) + ('. Shapes learned: {0} ({1}).' -f $s.Learned, $(if ($s.Characters) { $s.Characters } else { 'none yet' })) + $textLine
}
function Test-AuditRepeat($it) { return ($it.Why -eq 'same hit as before' -and -not $it.Review) }
function Test-AuditNeedsReview($smp) {
    if ($smp.Type -eq 'text' -or -not (Test-AuditCombat $smp)) { return (-not $smp.Reviewed) }   # text and menus: every picture until text is scored
    # The moving threshold for damage numbers (owner): a picture needs review when a box not answered yet (repeats
    # aside) has a confidence at or below how often numbers are read right (at most 95%); until 100 numbers are
    # answered, every unanswered box needs review.
    $nf = if ($script:benchRun) { @($script:benchRun.Fields | Where-Object { $_.Field -eq 'Damage numbers' })[0] } else { $null }
    $right = if ($nf -and $nf.Tested) { [double]$nf.Score } else { 0.0 }
    $thr = if ($nf -and $nf.Tested -ge 100) { [Math]::Min(0.95, $right) } else { -1 }
    foreach ($it in $smp.Items) {
        if ($it.Review -or ($ui.AuditHideRepeats.IsChecked -and (Test-AuditRepeat $it))) { continue }
        if (Test-PantheonNeedsReview -Confidence (Get-PantheonBoxConfidence -Item $it -ReadRight $right) -Threshold $thr) { return $true }
    }
    return $false
}
function Show-AuditSamples {
    $f = [string]$ui.AuditFilter.SelectedItem
    if (-not $script:benchRun) { try { $script:benchRun = Get-PantheonReadersLast -Root $root } catch { } }
    $pool = @($script:auditSamples)
    # Dropped pictures only under their own filter (owner: remove bad entries).
    $pool = @($pool | Where-Object { [bool]($f -eq 'Dropped pictures') -eq [bool]($_.PSObject.Properties['Dropped'] -and $_.Dropped) })
    switch ([string]$ui.AuditKind.SelectedItem) { 'Combat (damage numbers)' { $pool = @($pool | Where-Object { Test-AuditCombat $_ }) } 'Menus and other screens' { $pool = @($pool | Where-Object { -not (Test-AuditCombat $_) }) } }
    if ($ui.AuditHideRepeats.IsChecked) { $pool = @($pool | Where-Object { @($_.Items | Where-Object { -not (Test-AuditRepeat $_) }).Count }) }
    $list = @(switch ($f) {
        'Needs review' { @($pool | Where-Object { -not $_.Reviewed -and (Test-AuditNeedsReview $_) }) }
        'Accepted without asking' { @($pool | Where-Object { -not $_.Reviewed -and -not (Test-AuditNeedsReview $_) }) }
        'Answered' { @($pool | Where-Object { $_.Reviewed }) }
        'Numbers left out' { @($pool | Where-Object { @($_.Items | Where-Object { (Get-AuditState $_) -eq 'dropped' }).Count }) }
        'Reverse review (answered, least sure first)' {
            # Answered pictures, least sure first (owner): a reading that disagreed with your answer first.
            $nf = if ($script:benchRun) { @($script:benchRun.Fields | Where-Object { $_.Field -eq 'Damage numbers' })[0] } else { $null }
            $rr = if ($nf -and $nf.Tested) { [double]$nf.Score } else { 0.5 }
            @($pool | Where-Object { @($_.Items | Where-Object { $_.Review }).Count } | ForEach-Object { [pscustomobject]@{ S = $_; D = (Get-PantheonSampleDoubt -Sample $_ -ReadRight $rr) } } | Sort-Object D, { $_.S.T } | ForEach-Object { $_.S })
        }
        'All' { @($pool) }
        'Dropped pictures' { @($pool) }
        default { @($pool | Where-Object { -not $_.Reviewed }) }
    })
    $ui.AuditSamples.ItemsSource = @(foreach ($smp in $list) { $e = New-Object PantheonTrainer.AuditEntry; $e.Label = Get-AuditEntryLabel $smp; $e.Data = $smp; $e })
    if ($ui.AuditSamples.Items.Count) { $ui.AuditSamples.SelectedIndex = 0 } else { Show-AuditSample $null }
}
function Get-AuditCrop($r) {
    # The row's number, cut from the picture with a little margin.
    $src = $script:auditSrc
    if (-not $src) { return $null }
    $cr = New-Object System.Drawing.Rectangle(([Math]::Max(0, $r.X - 4)), ([Math]::Max(0, $r.Y - 4)), ($r.W + 8), ($r.H + 8))
    $cr.Intersect((New-Object System.Drawing.Rectangle(0, 0, $src.Width, $src.Height)))
    if ($cr.Width -le 0 -or $cr.Height -le 0) { return $null }
    $c = $src.Clone($cr, $src.PixelFormat); $img = ConvertTo-AuditImage $c; $c.Dispose(); return $img
}
function Update-AuditPicture {
    # The picture, enlarged (up to 3x) to fit, with each row's box and its number (the picked row thicker).
    $src = $script:auditSrc
    if (-not $src) { $ui.AuditPicture.Source = $null; return }
    $k = [Math]::Max(1.0, [Math]::Min(3.0, [Math]::Min(1600.0 / $src.Width, 900.0 / $src.Height))); $script:auditK = $k
    $big = New-Object System.Drawing.Bitmap([int]($src.Width * $k), [int]($src.Height * $k))
    $g = [System.Drawing.Graphics]::FromImage($big)
    $g.InterpolationMode = 'NearestNeighbor'; $g.PixelOffsetMode = 'Half'
    $g.DrawImage($src, 0, 0, $big.Width, $big.Height)
    # Lines and labels sized for the screen: a whole wide frame fitted into the window is shown about 4x smaller.
    $disp = Get-ZoomFit $script:zoomViews['audit'] $src.Width $src.Height
    $u = [Math]::Max(1.0, $k / [Math]::Max(0.05, $disp))
    $font = New-Object System.Drawing.Font('Segoe UI', [float](9 * $u), [System.Drawing.FontStyle]::Bold)
    $picked = @($ui.AuditItems.SelectedItems)
    foreach ($r in @($ui.AuditItems.ItemsSource)) {
        $col = [System.Drawing.ColorTranslator]::FromHtml($r.Swatch)
        $pen = New-Object System.Drawing.Pen($col, [float]($(if ($picked -contains $r) { 4 } else { 2 }) * $u))
        $g.DrawRectangle($pen, [float](($r.X - 2) * $k), [float](($r.Y - 2) * $k), [float](($r.W + 3) * $k), [float](($r.H + 3) * $k))
        $tb = New-Object System.Drawing.SolidBrush($col)
        $g.DrawString($r.Index, $font, $tb, [float](($r.X - 2) * $k), [float]([Math]::Max(0, ($r.Y - 2) * $k - 15 * $u)))
        $pen.Dispose(); $tb.Dispose()
    }
    $g.Dispose(); $font.Dispose()
    $ui.AuditPicture.Source = ConvertTo-AuditImage $big; $big.Dispose()
    if (-not $ui.AuditPicture.Width -or [double]::IsNaN($ui.AuditPicture.Width) -or $script:auditFitFor -ne $script:auditSample) { Set-ZoomFit $script:zoomViews['audit'] $src.Width $src.Height; $script:auditFitFor = $script:auditSample }
    $ui.AuditCanvas.Width = $ui.AuditPicture.Width; $ui.AuditCanvas.Height = $ui.AuditPicture.Height
}
function Get-AuditPoint($e) {
    # A mouse position on the shown picture, in the sample picture's pixels.
    $p = $e.GetPosition($ui.AuditPicture)
    $aw = [Math]::Max(1.0, $ui.AuditPicture.ActualWidth); $ah = [Math]::Max(1.0, $ui.AuditPicture.ActualHeight)
    return @{ DX = $p.X; DY = $p.Y; X = [int]([Math]::Max(0, [Math]::Min($script:auditSrc.Width - 1, $p.X / $aw * $script:auditSrc.Width))); Y = [int]([Math]::Max(0, [Math]::Min($script:auditSrc.Height - 1, $p.Y / $ah * $script:auditSrc.Height))) }
}
$ui.AuditPicture.add_MouseLeftButtonDown({
    param($sender, $e)
    if (-not $script:auditSrc -or -not $script:auditSample) { return }
    $script:auditDrag = Get-AuditPoint $e
    [Windows.Controls.Canvas]::SetLeft($ui.AuditBand, $script:auditDrag.DX); [Windows.Controls.Canvas]::SetTop($ui.AuditBand, $script:auditDrag.DY)
    $ui.AuditBand.Width = 0; $ui.AuditBand.Height = 0; $ui.AuditBand.Visibility = 'Visible'
    [void]$ui.AuditPicture.CaptureMouse(); $e.Handled = $true
})
$ui.AuditPicture.add_MouseMove({
    param($sender, $e)
    if (-not $script:auditDrag) { return }
    $p = $e.GetPosition($ui.AuditPicture); $d = $script:auditDrag
    [Windows.Controls.Canvas]::SetLeft($ui.AuditBand, [Math]::Min($p.X, $d.DX)); [Windows.Controls.Canvas]::SetTop($ui.AuditBand, [Math]::Min($p.Y, $d.DY))
    $ui.AuditBand.Width = [Math]::Abs($p.X - $d.DX); $ui.AuditBand.Height = [Math]::Abs($p.Y - $d.DY)
})
$ui.AuditPicture.add_MouseLeftButtonUp({
    param($sender, $e)
    if (-not $script:auditDrag) { return }
    $a = $script:auditDrag; $b = Get-AuditPoint $e; $script:auditDrag = $null
    $ui.AuditPicture.ReleaseMouseCapture(); $ui.AuditBand.Visibility = 'Collapsed'
    $x0 = [Math]::Min($a.X, $b.X); $y0 = [Math]::Min($a.Y, $b.Y); $w = [Math]::Abs($b.X - $a.X) + 1; $h = [Math]::Abs($b.Y - $a.Y) + 1
    $rows = @($ui.AuditItems.ItemsSource)
    $mods = [Windows.Input.Keyboard]::Modifiers
    if ($w -lt 4 -or $h -lt 4) {
        # A click: pick the row whose box is under it (the smallest one); Ctrl+click adds it to the selection.
        $hit = @($rows | Where-Object { $b.X -ge $_.X - 2 -and $b.X -le $_.X + $_.W + 2 -and $b.Y -ge $_.Y - 2 -and $b.Y -le $_.Y + $_.H + 2 } | Sort-Object { $_.W * $_.H })
        if ($hit.Count) {
            if ($mods -band [Windows.Input.ModifierKeys]::Control) { if ($ui.AuditItems.SelectedItems.Contains($hit[0])) { [void]$ui.AuditItems.SelectedItems.Remove($hit[0]) } else { [void]$ui.AuditItems.SelectedItems.Add($hit[0]) } }
            else { $ui.AuditItems.SelectedItem = $hit[0] }
            $ui.AuditItems.ScrollIntoView($hit[0])
        }
        return
    }
    if ($mods -band [Windows.Input.ModifierKeys]::Shift) {
        # Shift+drag: select every box inside (owner: answer several boxes at once).
        $in = @($rows | Where-Object { $_.X -ge $x0 -and $_.Y -ge $y0 -and $_.X + $_.W -le $x0 + $w -and $_.Y + $_.H -le $y0 + $h })
        $ui.AuditItems.SelectedItems.Clear(); foreach ($x in $in) { [void]$ui.AuditItems.SelectedItems.Add($x) }
        $ui.AuditSaved.Foreground = $dim; $ui.AuditSaved.Text = '{0} boxes selected: an answer picked on one of them goes to all.' -f $in.Count
        Update-AuditPicture; return
    }
    $picked = $ui.AuditItems.SelectedItem
    if ($ui.AuditRedraw.IsChecked -and $picked) {
        $picked.X = $x0; $picked.Y = $y0; $picked.W = $w; $picked.H = $h
        if ($picked.Origin -ne 'owner') { $picked.Origin = 'redrawn'; if ($picked.Reading -notlike '*(box redrawn*') { $picked.Reading += ' (box redrawn by you)' } }
        $picked.Picture = Get-AuditCrop $picked
        $ui.AuditRedraw.IsChecked = $false
        $ui.AuditSaved.Foreground = $dim; $ui.AuditSaved.Text = 'Box {0} redrawn. Save to keep it.' -f $picked.Index
    } else {
        # A new box: the next free u-number in this picture.
        $n = 1; foreach ($r in $rows) { if ($r.Index -match '^u(\d+)$' -and [int]$Matches[1] -ge $n) { $n = [int]$Matches[1] + 1 } }
        foreach ($id in $script:auditRemoved) { if ($id -match '#u(\d+)$' -and [int]$Matches[1] -ge $n) { $n = [int]$Matches[1] + 1 } }
        $r = New-Object PantheonTrainer.AuditRow
        $r.Id = $script:auditSample.Id + '#u' + $n; $r.Index = 'u' + $n; $r.Swatch = $auditColour.added; $r.Origin = 'owner'
        $r.X = $x0; $r.Y = $y0; $r.W = $w; $r.H = $h; $r.Picture = Get-AuditCrop $r
        $r.Reading = 'a box you drew'; $r.Areas = [string[]]$auditChoices.Areas; $r.Kinds = [string[]]$auditChoices.Kinds
        $r.Mode = $(if ($script:auditSample.Type -eq 'text') { 'text' } else { 'number' })
        if (Test-AuditCombat $script:auditSample) { $r.Area = 'Damage number'; $r.Kind = 'Normal (white)' } else { $r.Area = 'UI text'; $r.Kind = 'Label' }
        $r.ValueText = ''; $r.Status = $false
        $rows += $r
        $ui.AuditItems.ItemsSource = ConvertTo-AuditRowList $rows; $ui.AuditItems.SelectedItem = $r; $ui.AuditItems.ScrollIntoView($r)
        $ui.AuditSaved.Foreground = $dim; $ui.AuditSaved.Text = 'Box {0} added: say what it is and what it says, then save.' -f $r.Index
    }
    $ui.AuditItems.Items.Refresh(); Update-AuditPicture
})
$ui.AuditItems.add_SelectionChanged({ param($sender, $e) if ($e.OriginalSource -eq $ui.AuditItems -and $script:auditSrc) { Update-AuditPicture } })
function Remove-AuditBox {
    # Deletes the selected boxes from the picture (owner): a box you drew is forgotten; a trainer's box is saved as
    # Not damage / Not text (so the reading is still scored) and no longer shown.
    $picked = @($ui.AuditItems.SelectedItems)
    if (-not $picked.Count) { $ui.AuditSaved.Foreground = $gold; $ui.AuditSaved.Text = 'Select a box first: click it on the picture or its row.'; return }
    foreach ($x in $picked) { if ($x.Origin -eq 'owner') { $script:auditRemoved.Add($x.Id) } else { $script:auditDeleted.Add($x.Id); $script:auditDeletedMode[$x.Id] = $x.Mode } }
    $at = $ui.AuditItems.SelectedIndex
    $ui.AuditItems.ItemsSource = ConvertTo-AuditRowList @(@($ui.AuditItems.ItemsSource) | Where-Object { $picked -notcontains $_ })
    if ($ui.AuditItems.Items.Count) { $ui.AuditItems.SelectedIndex = [Math]::Max(0, [Math]::Min($at, $ui.AuditItems.Items.Count - 1)) }
    $ui.AuditSaved.Foreground = $dim; $ui.AuditSaved.Text = '{0} deleted. Save to keep the change.' -f $(if ($picked.Count -eq 1) { 'Box ' + $picked[0].Index } else { [string]$picked.Count + ' boxes' })
    Update-AuditPicture
}
$ui.AuditRemove.add_Click({ Remove-AuditBox })
# The selected box follows what you work on in its row (a click on its fields, or Tab into them).
# (A row already in a multiple selection keeps it, so an answer picked there goes to all; Ctrl/Shift+click as usual.)
$ui.AuditItems.add_GotKeyboardFocus({ param($sender, $e) $dc = $e.OriginalSource.DataContext; if ($dc -is [PantheonTrainer.AuditRow] -and -not $ui.AuditItems.SelectedItems.Contains($dc)) { $ui.AuditItems.SelectedItem = $dc } })
$ui.AuditItems.AddHandler([Windows.UIElement]::PreviewMouseLeftButtonDownEvent, [Windows.Input.MouseButtonEventHandler]{ param($sender, $e) if ([Windows.Input.Keyboard]::Modifiers -ne 'None') { return }; $dc = $e.OriginalSource.DataContext; if ($dc -is [PantheonTrainer.AuditRow] -and -not $ui.AuditItems.SelectedItems.Contains($dc)) { $ui.AuditItems.SelectedItem = $dc } }, $true)
$script:auditSnap = $null; $script:auditSwitching = $false
function Show-AuditSample($smp) {
    $script:auditSample = $smp; $script:auditSnap = $null
    $ui.AuditSaved.Text = ''
    if (-not $smp -or -not (Test-Path -LiteralPath $smp.Image)) {
        $ui.AuditPicture.Source = $null; $ui.AuditItems.ItemsSource = $null
        $ui.AuditSampleInfo.Text = $(if ($smp) { 'The picture for this sample is missing.' } else { 'Nothing to show with this filter.' })
        $ui.AuditOpenFrame.IsEnabled = $false; $ui.AuditSave.IsEnabled = $false; $ui.AuditReset.IsEnabled = $false
        return
    }
    if ($script:auditSrc) { $script:auditSrc.Dispose() }
    $script:auditSrc = Read-AuditBitmap $smp.Image; $src = $script:auditSrc
    $script:auditRemoved.Clear(); $script:auditDeleted.Clear(); $ui.AuditRedraw.IsChecked = $false
    $isText = $smp.Type -eq 'text'
    # Suggestions from what was learned so far (owner): text from your earlier text answers, numbers re-read with the
    # digit shapes learned up to now (both recomputed after each save).
    if (-not $script:textLearned) { try { $script:textLearned = Get-PantheonTextLearned -Root $root } catch { $script:textLearned = $null } }
    if (-not $isText -and $null -eq $script:numTemplates) { try { $script:numTemplates = Get-PantheonNumberTemplates -Root $root } catch { $script:numTemplates = $null } }
    # The screen first (owner: parse by screen): it decides what the number finder's boxes are.
    $sug = $null
    if (-not $smp.Screen -and $isText) { $sug = Get-PantheonScreenFromText -Learned $script:textLearned -Lines @($smp.Items | ForEach-Object { $_.Text }) }
    $smp | Add-Member -NotePropertyName Suggested -NotePropertyValue $(if ($sug) { $sug.Screen } elseif ($smp.Context) { $smp.Context } else { '' }) -Force
    $combat = Test-AuditCombat $smp
    $rows = @(foreach ($it in @($smp.Items | Where-Object { -not ($ui.AuditHideRepeats.IsChecked -and $combat -and (Test-AuditRepeat $_)) -and -not ($_.Review -and $_.Review.PSObject.Properties['deleted'] -and $_.Review.deleted) })) {
        $r = New-Object PantheonTrainer.AuditRow
        $r.Id = $it.Id; $r.Index = $(if ($it.Origin -eq 'owner') { 'u' + ($it.I - 100) } else { [string]$it.I }); $r.Swatch = $auditColour[$(if (-not $combat -and -not $isText -and (Get-AuditState $it) -ne 'wrong' -and $it.Origin -ne 'owner') { 'text' } else { Get-AuditState $it })]
        $r.X = $it.X; $r.Y = $it.Y; $r.W = $it.W; $r.H = $it.H; $r.Origin = $it.Origin; $r.Mode = $(if ($isText) { 'text' } else { 'number' })
        $r.Picture = Get-AuditCrop $r
        $r.Areas = [string[]]$auditChoices.Areas; $r.Kinds = [string[]]$auditChoices.Kinds
        if ($isText) {
            $r.Reading = if ($it.Origin -eq 'owner') { 'a box you drew' } else { 'OCR read "{0}"{1}' -f $it.Text, $(if ($it.Origin -eq 'redrawn') { ' (box redrawn by you)' } else { '' }) }
        } else {
            $read = if ($it.Value -ge 0) { 'read "{0}" = {1:N0}' -f $it.Text, $it.Value } elseif ($it.Text) { 'read "{0}", not a number' -f $it.Text } else { 'no reading' }
            $r.Reading = if ($it.Origin -eq 'owner') { 'a box you drew' } else { '{0}, {1} shapes{2}{3}; {4}; {5}{6}' -f $it.Colour, $it.Glyphs, $(if ($it.Icon) { ', icon' } else { '' }), $(if ($it.Bangs) { ', ' + ('!' * $it.Bangs) } else { '' }), $read, $(if ($combat) { $it.Why } else { 'not combat: UI text?' }), $(if ($it.Origin -eq 'redrawn') { ' (box redrawn by you)' } else { '' }) }
        }
        if ($it.Review) {
            $ba = ConvertTo-PantheonBoxAnswer -Review $it.Review -Type $(if ($isText) { 'text' } else { 'numbers' })
            $r.Area = $ba.What
            if ($ba.What -like 'Damage number*') {
                $r.Kind = $(if ($ba.Kind) { $ba.Kind } else { 'Normal (white)' })
                $r.ValueText = $(if ($isText) { $ba.Says } else { Format-AuditValue ([double]$it.Review.value) })
                if (-not $isText) { $r.Status = [bool]$it.Review.status; if ($it.Review.PSObject.Properties['statuses']) { $r.Statuses = [string[]]@($it.Review.statuses) } }
            } elseif ($ba.What -like 'UI text*') { $r.Kind = $(if ($ba.Role) { $ba.Role } else { 'Label' }); $r.ValueText = $ba.Says }
            else { $r.Kind = ''; $r.ValueText = '' }
        } elseif ($isText -or -not $combat) {
            # Text, or the number finder's box on a menu (owner: those are UI text, not hits).
            $r.Area = 'UI text'; $r.ValueText = $it.Text; $r.Kind = $(if ($it.Text -match '\p{L}' -or -not $it.Text) { 'Label' } else { 'Stat value' })
            $sg = if ($it.Origin -ne 'owner') { Get-PantheonTextSuggestion -Learned $script:textLearned -Text $it.Text } else { $null }
            if ($sg) {
                $r.Area = $sg.What; $r.ValueText = $sg.Says
                $r.Kind = $(if ($sg.What -like 'UI text*') { $(if ($sg.Role) { $sg.Role } else { 'Label' }) } elseif ($sg.What -like 'Damage number*') { $(if ($sg.Kind) { $sg.Kind } else { 'Normal (white)' }) } else { '' })
                $r.Reading += '; suggested: ' + $sg.From
            }
        } else {
            $r.Area = $(if ($it.Why -eq 'same hit as before') { 'Damage number: same hit as before' } else { 'Damage number' })
            $r.ValueText = $(if ($it.Value -ge 0) { $it.Text -replace '\s', '' } else { '' })
            $r.Kind = Get-PantheonNumberKind -Colour $it.Colour -Bangs $it.Bangs; $r.Status = $it.Icon
            # Read again with the digit shapes learned so far; the closer reading is the suggestion.
            if ($script:numTemplates -and $script:numTemplates.Count -and $it.Origin -eq 'trainer') {
                try {
                    $sh = Read-PantheonNumberByShapes -Bitmap $script:auditSrc -Number (ConvertTo-PantheonDamageNumber $it) -Templates $script:numTemplates
                    if ($sh -and (Select-PantheonNumberReading -Ocr $it.Ocr -Shapes $sh) -eq 'shapes' -and [Math]::Abs($sh.Value - $it.Value) -ge 0.5) {
                        $r.ValueText = $sh.Text; $r.Reading += '; learned shapes now read "{0}" (suggested)' -f $sh.Text
                    }
                } catch { }
            }
        }
        $r
    })
    # The screen button: your answer; else what the words on it suggest from your earlier answers; else the watcher's guess.
    $ui.AuditScreen.Content = $(if ($smp.Screen) { $smp.Screen } elseif ($smp.Suggested) { $smp.Suggested } else { 'Choose...' })
    $ui.AuditScreen.ToolTip = $(if ($smp.Screen) { 'Your answer. Pick to change it.' } elseif ($sug) { 'Suggested from the words on this picture and the screens you gave before (not saved yet): pick to confirm or change it.' } elseif ($smp.Context) { 'The trainer''s guess (not saved yet): pick to confirm or change it.' } else { 'Which screen or menu this picture is.' })
    $ui.AuditItems.ItemsSource = ConvertTo-AuditRowList $rows
    Update-AuditPicture
    $who = if ($smp.Type -eq 'text') { 'text picture' } elseif ($smp.Name) { $smp.Name + $(if ($smp.Level) { ', level ' + $smp.Level } else { '' }) } else { 'enemy not read' }
    $ui.AuditSampleInfo.Text = '{0} - {1}{2}; {3} numbers found. Frame {4}.' -f ([DateTimeOffset]::FromUnixTimeMilliseconds($smp.T).LocalDateTime.ToString('HH:mm:ss.fff')), $who, $(if ($smp.Weapon) { ', ' + $smp.Weapon } else { '' }), $smp.Items.Count, $(if (Test-Path -LiteralPath $smp.Frame) { 'saved' } else { 'not kept' })
    $ui.AuditSampleInfo.Text = $ui.AuditSampleInfo.Text -replace ' numbers found', $(if ($smp.Type -eq 'text') { ' lines of text' } else { ' numbers found' })
    $ui.AuditOpenFrame.IsEnabled = (Test-Path -LiteralPath $smp.Frame); $ui.AuditSave.IsEnabled = $true; $ui.AuditReset.IsEnabled = $true
    $script:auditSnap = Get-AuditSnapshot
    if (-not $combat -and -not $isText) { $ui.AuditSampleInfo.Text += ' Not a combat screen: the number finder''s boxes are shown as UI text.' }
    if ($smp.PSObject.Properties['Dropped'] -and $smp.Dropped) { $ui.AuditSampleInfo.Text += ' DROPPED (' + $smp.DropReason + '): left out of the dataset; Drop this picture... > Restore takes it back.' }
}
function Import-AuditRecordings {
    $sel = if ($ui.AuditRec.SelectedItem) { $ui.AuditRec.SelectedItem.Data } else { '' }
    $recs = Get-AuditRecordingEntries
    $ui.AuditRec.ItemsSource = $recs
    Show-NumberScore
    $pick = @(@($recs | Where-Object { $_.Data -eq $sel }) + @($recs | Where-Object { $_.Label -notlike '*nothing scanned*' }) + @($recs))
    if ($pick.Count) { $ui.AuditRec.SelectedItem = $pick[0] } else { $script:auditDir = ''; $script:auditSamples = @(); Show-AuditSamples }
}
function Open-AuditRecording([string]$dir) {
    # Every picture with readable text (owner): damage numbers on any screen, and text pictures.
    $script:auditDir = $dir
    $script:auditSamples = @(Get-PantheonOcrSamples -Dir $dir)
    $hasN = @($script:auditSamples | Where-Object { $_.Type -ne 'text' }).Count; $hasT = @($script:auditSamples | Where-Object { $_.Type -eq 'text' }).Count
    $ui.AuditFind.Content = $(if ($hasN) { 'Scan this recording for numbers again' } else { 'Scan this recording for damage numbers' })
    $ui.AuditScanText.Content = $(if ($hasT) { 'Scan this recording for text again' } else { 'Scan this recording for text' })
    Show-AuditSamples
}
$ui.AuditFilter.ItemsSource = @('Not answered', 'Needs review', 'Accepted without asking', 'Reverse review (answered, least sure first)', 'All', 'Answered', 'Numbers left out', 'Dropped pictures')
$ui.AuditKind.ItemsSource = @('All pictures', 'Combat (damage numbers)', 'Menus and other screens'); $ui.AuditKind.SelectedIndex = 0
$ui.AuditKind.add_SelectionChanged({ if ($script:auditDir) { Show-AuditSamples } })
$ui.AuditHideRepeats.add_Click({ if ($script:auditDir) { Show-AuditSamples } })
$ui.AuditItems.add_PreviewKeyDown({
    param($sender, $e)
    # Keyboard (owner): Tab moves through the boxes' fields; Enter saves this picture and opens the next.
    if ($e.Key -eq [Windows.Input.Key]::Delete -and $e.OriginalSource -isnot [Windows.Controls.TextBox]) { $e.Handled = $true; Remove-AuditBox; return }
    if ($e.Key -ne [Windows.Input.Key]::Enter -or $e.OriginalSource -is [Windows.Controls.Button]) { return }
    $e.Handled = $true
    $ui.AuditSave.RaiseEvent((New-Object Windows.RoutedEventArgs([Windows.Controls.Primitives.ButtonBase]::ClickEvent)))
})
$ui.AuditFilter.SelectedIndex = 0
$ui.AuditFilter.add_SelectionChanged({ if ($script:auditDir) { Show-AuditSamples } })
$ui.AuditRec.add_SelectionChanged({ if ($ui.AuditRec.SelectedItem) { if (Test-AuditChanged) { [void](Save-AuditCurrent) }; Open-AuditRecording $ui.AuditRec.SelectedItem.Data } })
$ui.AuditSamples.add_SelectionChanged({
    param($sender, $e)
    if ($script:auditSwitching) { return }
    # Answers changed on the picture being left are saved first (2026-11-22: moving on without Save lost them).
    if (Test-AuditChanged) {
        $left = $script:auditSample
        if (-not (Save-AuditCurrent)) {
            # Cannot be saved yet (the reason is shown): stay on that picture.
            $script:auditSwitching = $true
            $back = @(@($ui.AuditSamples.ItemsSource) | Where-Object { $_.Data -eq $left })[0]
            if ($back) { $ui.AuditSamples.SelectedItem = $back }
            $script:auditSwitching = $false
            return
        }
        $was = @(@($ui.AuditSamples.ItemsSource) | Where-Object { $_.Data -eq $left })[0]
        if ($was) { $was.Label = Get-AuditEntryLabel $left; $ui.AuditSamples.Items.Refresh() }
        $saved = 'Answers on the picture you left were saved.'
    } else { $saved = '' }
    if ($ui.AuditSamples.SelectedItem) { Show-AuditSample $ui.AuditSamples.SelectedItem.Data }
    if ($saved) { $ui.AuditSaved.Foreground = $green; $ui.AuditSaved.Text = $saved }
})
$ui.Tabs.add_SelectionChanged({ param($sender, $e) if ($e.OriginalSource -eq $ui.Tabs -and $ui.Tabs.SelectedItem -ne $ui.AuditTab -and (Test-AuditChanged)) { [void](Save-AuditCurrent) } })
$window.add_Closing({ try { if (Test-AuditChanged) { [void](Save-AuditCurrent) } } catch { } })
function Save-AuditAnswers($smp, $rows, [string[]]$removed = @(), [string[]]$deleted = @(), [string]$source = '') {
    # Saves a picture's box answers in the store of its kind (numbers or text), from the one answer list.
    $isText = $smp.Type -eq 'text'
    $type = if ($isText) { 'text' } else { 'numbers' }
    $out = @(foreach ($x in $rows) {
        $m = ConvertFrom-PantheonBoxAnswer -What $x.Area -Type $type
        $o = if ($isText) { [pscustomobject]@{ Id = $x.Id; Area = $m.Area; Says = $(if ($m.Damage -or $m.Text) { $x.ValueText } else { '' }); Kind = $(if ($m.Damage) { $x.Kind } else { '' }); Role = $(if ($m.Text) { $x.Kind } else { '' }); What = $x.Area } }
             else { [pscustomobject]@{ Id = $x.Id; Area = $m.Area; Value = $(if ($m.Area -in 'One number', 'Same hit as before') { $x.ValueText } else { '' }); Kind = $(if ($m.Damage) { $x.Kind } else { '' })
                    Status = ($m.Damage -and ([bool]$x.Status -or @($x.Statuses).Count -gt 0)); Statuses = $(if ($m.Damage -and $null -ne $x.Statuses) { @($x.Statuses) } else { $null })
                    What = $(if ($m.Damage) { '' } else { $x.Area }); Role = $(if ($m.Text) { $x.Kind } else { '' }); Says = $(if ($m.Text) { $x.ValueText } else { '' }) } }
        if ($source) { $o | Add-Member -NotePropertyName Source -NotePropertyValue $source }
        if ($x.Origin -in 'owner', 'redrawn') { $o | Add-Member -NotePropertyName Box -NotePropertyValue ([pscustomobject]@{ x = $x.X; y = $x.Y; w = $x.W; h = $x.H }); $o | Add-Member -NotePropertyName Origin -NotePropertyValue $x.Origin }
        $o })
    if ($isText) {
        Save-PantheonTextReview -Root $root -Remove $removed -Items @($out + @($deleted | ForEach-Object { [pscustomobject]@{ Id = $_; Area = 'Not text'; Says = ''; Kind = ''; Deleted = $true } }))
    } else {
        # Repeats hidden from the list are saved as the trainer read them (the same hit seen again).
        $shown = @{}; foreach ($x in $rows) { $shown[$x.Id] = $true }
        $hidden = @($smp.Items | Where-Object { -not $shown.ContainsKey($_.Id) -and -not $_.Review -and (Test-AuditRepeat $_) -and (Test-AuditCombat $smp) } | ForEach-Object { [pscustomobject]@{ Id = $_.Id; Area = 'Same hit as before'; Value = $(if ($_.Value -ge 0) { $_.Text -replace '\s', '' } else { '' }); Kind = (Get-PantheonNumberKind -Colour $_.Colour -Bangs $_.Bangs); Status = [bool]$_.Icon } })
        Save-PantheonNumberReview -Root $root -Remove $removed -Items @($out + $hidden + @($deleted | ForEach-Object { [pscustomobject]@{ Id = $_; Area = 'Not damage'; Value = ''; Kind = ''; Status = $false; Deleted = $true } }))
    }
}
function Invoke-AuditRepeats($smp, $rows) {
    # The same screen again (owner: answer it once): in pictures of the same screen within two minutes, a box in the
    # same place that read the same gets this answer too (saved as 'repeat'; Reverse review finds them). Menus only:
    # on combat screens damage numbers move, so nothing is copied there.
    if (Test-AuditCombat $smp) { return 0 }
    $scr = Get-AuditScreen $smp
    $cands = @($script:auditSamples | Where-Object { $_.Id -ne $smp.Id -and $_.Type -eq $smp.Type -and -not ($_.PSObject.Properties['Dropped'] -and $_.Dropped) -and [Math]::Abs($_.T - $smp.T) -le 120000 -and (Get-AuditScreen $_) -eq $scr -and @($_.Items | Where-Object { -not $_.Review }).Count })
    if (-not $cands.Count) { return 0 }
    $textOf = @{}; foreach ($it in $smp.Items) { $textOf[$it.Id] = [string]$it.Text }
    $answered = @($rows | Where-Object { $_.Origin -eq 'trainer' } | ForEach-Object { [pscustomobject]@{ X = $_.X; Y = $_.Y; W = $_.W; H = $_.H; Text = [string]$textOf[$_.Id]; Answer = $_ } })
    $hits = @(Find-PantheonRepeatBoxes -Answered $answered -Samples $cands)
    if (-not $hits.Count) { return 0 }
    foreach ($g in @($hits | Group-Object { $_.Sample.Id })) {
        $c = $g.Group[0].Sample
        $copy = @($g.Group | ForEach-Object { $a = $_.Answer; [pscustomobject]@{ Id = $_.Item.Id; Area = $a.Area; ValueText = $a.ValueText; Kind = $a.Kind; Status = $a.Status; Statuses = $a.Statuses; Origin = 'trainer'; X = $_.Item.X; Y = $_.Item.Y; W = $_.Item.W; H = $_.Item.H } })
        Save-AuditAnswers $c $copy -source 'repeat'
    }
    # The pictures in memory as the files now say.
    $rv = if ($smp.Type -eq 'text') { Get-PantheonTextReviews -Root $root } else { Get-PantheonNumberReviews -Root $root }
    foreach ($g in @($hits | Group-Object { $_.Sample.Id })) {
        $c = $g.Group[0].Sample
        foreach ($it in $c.Items) { if (-not $it.Review -and $rv.ContainsKey([string]$it.Id)) { $it.Review = $rv[[string]$it.Id] } }
        $c.Reviewed = (@($c.Items | Where-Object { $_.Review }).Count -eq $c.Items.Count -and $c.Items.Count -gt 0)
        if (-not $c.Screen -and $scr) { try { Save-PantheonSampleScreen -Root $root -Id $c.Id -Screen $scr; $c.Screen = $scr } catch { } }
    }
    $script:auditRepeatPictures = @($hits | ForEach-Object { $_.Sample.Id } | Sort-Object -Unique).Count
    return $hits.Count
}
function ConvertTo-AuditRowList($rows) {
    # The rows as plain objects in a typed list: PowerShell's wrappers around them made selections made in code (and
    # comparisons) miss the list's own items (2026-11-22).
    $l = New-Object 'System.Collections.Generic.List[PantheonTrainer.AuditRow]'
    foreach ($x in @($rows)) { if ($x) { $l.Add([PantheonTrainer.AuditRow]$x.psobject.BaseObject) } }
    return , $l
}
function Get-AuditSnapshot {
    # The picture's answers as one string: a change since it was shown or saved means there is something to save.
    $rows = @(@($ui.AuditItems.ItemsSource) | Where-Object { $_ })
    return ((@($rows | ForEach-Object { '{0}|{1}|{2}|{3}|{4}|{5},{6},{7},{8}' -f $_.Id, $_.Area, $_.ValueText, $_.Kind, (@($_.Statuses) -join '+'), $_.X, $_.Y, $_.W, $_.H }) -join ';') + '#' + @($script:auditRemoved).Count + '/' + @($script:auditDeleted).Count)
}
function Test-AuditChanged { return ($script:auditSample -and $null -ne $script:auditSnap -and (Get-AuditSnapshot) -ne $script:auditSnap) }
function Save-AuditCurrent {
    # Saves the shown picture's answers; $false (with the reason shown) when they cannot be saved yet.
    $smp = $script:auditSample

    $smp = $script:auditSample
    if (-not $smp) { return $true }
    $rows = @(@($ui.AuditItems.ItemsSource) | Where-Object { $_ })
    if (-not $rows.Count -and -not $script:auditRemoved.Count -and -not $script:auditDeleted.Count) { $ui.AuditSaved.Foreground = $gold; $ui.AuditSaved.Text = 'Nothing to save here: this picture has no boxes. Draw a box, or pick another picture.'; return $true }
    $isText = $smp.Type -eq 'text'
    # A damage number must be typed as shown.
    $bad = @($rows | Where-Object { $_.ValueText -and $_.Area -in 'Damage number', 'Damage number: same hit as before' -and (ConvertTo-PantheonNumberValue $_.ValueText) -lt 0 })
    if ($bad.Count) { $ui.AuditSaved.Text = 'Box ' + (($bad | ForEach-Object { $_.Index }) -join ', ') + ': type the number as shown (430, 1,437, 1.3K) or leave it blank.'; $ui.AuditSaved.Foreground = $gold; return $false }
    $owned = @($rows | Where-Object { $_.Origin -eq 'owner' -and (-not $_.ValueText) -and $_.Area -in 'Damage number', 'UI text' })
    if ($owned.Count) { $ui.AuditSaved.Text = 'Box ' + (($owned | ForEach-Object { $_.Index }) -join ', ') + ': you drew it - type what it says (or delete it).'; $ui.AuditSaved.Foreground = $gold; return $false }
    # The screen: the suggestion is saved as your answer when you did not change it (before repeats, which follow it).
    $guess = Get-AuditScreen $smp
    if (-not $smp.Screen -and $guess) { try { Save-PantheonSampleScreen -Root $root -Id $smp.Id -Screen $guess; $smp.Screen = $guess } catch { } }
    Save-AuditAnswers $smp $rows @($script:auditRemoved) @($script:auditDeleted)
    $script:auditDeleted.Clear(); $script:auditDeletedMode.Clear()
    $script:auditRepeatPictures = 0
    $nRep = 0; try { $nRep = Invoke-AuditRepeats $smp $rows } catch { }
    $script:auditLastRepeats = $nRep
    # What was learned changes with this save: the next pictures' suggestions are worked out again.
    $script:textLearned = $null; if (-not $isText) { $script:numTemplates = $null }
    # The sample in memory as the files now say (boxes drawn, redrawn or removed).
    $fresh = if ($isText) { @(Get-PantheonTextSamples -Dir $script:auditDir -Only $smp.Id) } else { @(Get-PantheonNumberSamples -Dir $script:auditDir -Reviews (Get-PantheonNumberReviews -Root $root) -Only $smp.Id) }
    if ($fresh.Count) { $smp.Items = $fresh[0].Items }
    $script:auditRemoved.Clear()
    $smp.Reviewed = $true
    if (-not $isText -and (Test-AuditCombat $smp)) { try { [void](Update-PantheonNumberGlyphs -Root $root -Sample $smp -Recording (Split-Path $script:auditDir -Leaf)) } catch { } }
    $script:auditSnap = Get-AuditSnapshot
    return $true
}
$ui.AuditSave.add_Click({
    if (-not (Save-AuditCurrent)) { return }
    $smp = $script:auditSample; if (-not $smp) { return }
    $rows = @(@($ui.AuditItems.ItemsSource) | Where-Object { $_ })
    # Next picture: in 'Not answered' this one (and repeats answered with it) leave the list.
    $at = $ui.AuditSamples.SelectedIndex
    if ([string]$ui.AuditFilter.SelectedItem -eq 'Not answered') { Show-AuditSamples; if ($ui.AuditSamples.Items.Count) { $ui.AuditSamples.SelectedIndex = [Math]::Min($at, $ui.AuditSamples.Items.Count - 1) } }
    else { $ui.AuditSamples.SelectedItem.Label = Get-AuditEntryLabel $smp; $ui.AuditSamples.Items.Refresh(); if ($at + 1 -lt $ui.AuditSamples.Items.Count) { $ui.AuditSamples.SelectedIndex = $at + 1 } }
    $ui.AuditSaved.Foreground = $green
    $nRep = $script:auditLastRepeats
    $ui.AuditSaved.Text = 'Saved {0} answers.' -f $rows.Count + $(if ($nRep) { ' The same answers went to {0} boxes in {1} other pictures of this screen (repeats; Reverse review shows them).' -f $nRep, $script:auditRepeatPictures } else { '' })})
# Dropping a picture (owner: remove bad entries): a reason, or restore a dropped one.
$ui.AuditDrop.add_Click({
    $smp = $script:auditSample
    if (-not $smp) { return }
    $menu = New-Object Windows.Controls.ContextMenu; $menu.PlacementTarget = $ui.AuditDrop; $menu.Placement = 'Top'
    $isDropped = [bool]($smp.PSObject.Properties['Dropped'] -and $smp.Dropped)
    $choices = if ($isDropped) { @('Restore this picture') } else { @((Get-PantheonFieldChoices -Root $root -Field 'dropReasons') | ForEach-Object { 'Drop: ' + $_ }) }
    foreach ($c in $choices) {
        $mi = New-Object Windows.Controls.MenuItem; $mi.Header = $c; $mi.Tag = $c
        $mi.add_Click({
            param($sender, $e)
            $x = $script:auditSample; $t = [string]$sender.Tag
            if ($t -eq 'Restore this picture') { Set-PantheonDroppedSample -Root $root -Id $x.Id -Restore; $x.Dropped = $false; $x.DropReason = '' }
            else { $why = $t.Substring(6); Set-PantheonDroppedSample -Root $root -Id $x.Id -Reason $why; $x.Dropped = $true; $x.DropReason = $why }
            $at = $ui.AuditSamples.SelectedIndex
            Show-AuditSamples
            if ($ui.AuditSamples.Items.Count) { $ui.AuditSamples.SelectedIndex = [Math]::Max(0, [Math]::Min($at, $ui.AuditSamples.Items.Count - 1)) }
            $ui.AuditSaved.Foreground = $green; $ui.AuditSaved.Text = $(if ($t -eq 'Restore this picture') { 'Picture restored.' } else { 'Picture dropped (' + $t.Substring(6) + '): left out of the dataset, scores and learning.' })
        })
        [void]$menu.Items.Add($mi)
    }
    $menu.IsOpen = $true
})
$ui.AuditNoDamage.add_Click({
    # Every box in the picture is not a hit: saved as Not damage, then the next picture.
    if (-not $script:auditSample) { return }
    foreach ($r in @($ui.AuditItems.ItemsSource)) { $r.Area = 'Noise (not text)'; $r.Kind = ''; $r.ValueText = '' }
    $ui.AuditSave.RaiseEvent((New-Object Windows.RoutedEventArgs([Windows.Controls.Button]::ClickEvent)))
})
$ui.AuditReset.add_Click({
    # Shows the trainer's reading again (answers already saved stay until this picture is saved again).
    $smp = $script:auditSample
    if (-not $smp) { return }
    $keep = @{}; foreach ($it in $smp.Items) { $keep[$it.Id] = $it.Review; $it.Review = $null }
    Show-AuditSample $smp
    foreach ($it in $smp.Items) { $it.Review = $keep[$it.Id] }
    $ui.AuditSaved.Foreground = $dim; $ui.AuditSaved.Text = 'Showing the trainer''s reading. Save to replace your earlier answers for this picture.'
})
$ui.AuditRescore.add_Click({ Show-NumberScore; if ($ui.AuditQualityCard.IsExpanded) { Show-OcrQuality } })
function Show-OcrQuality {
    # The OCR measurements (owner): worked out when opened or recalculated (a few seconds).
    $ui.AuditQuality.Text = 'Measuring (in the background)...'
    Start-Background 'ocr measurements' 'param($r) (Format-PantheonOcrQuality (Measure-PantheonOcrQuality -Root $r)) -join "`n"' @($root) { param($res, $err) $ui.AuditQuality.Text = $(if ($err) { 'Not available: ' + $err } else { [string]$res }) }
}
$ui.AuditQualityCard.add_Expanded({ Show-OcrQuality })
# Text scan (owner: every picture with readable text): Windows OCR on the whole frames, one a tick.
$textTimer = New-Object Windows.Threading.DispatcherTimer
$textTimer.Interval = [TimeSpan]::FromMilliseconds(250)
$textTimer.add_Tick({
    # The scan runs in the background; this shows how far it got.
    $x = $script:textScan
    $ui.AuditBar.Value = $(if ($x.Total) { $x.Done / $x.Total } else { 0 })
    $ui.AuditSampleInfo.Text = 'Reading text: {0} of {1} frames, {2} text pictures so far (the window stays usable).' -f $x.Done, $x.Total, $x.Kept
    if ($x.Finished) {
        $textTimer.Stop(); $script:textScan = $null
        $ui.AuditScanText.IsEnabled = $true; $ui.AuditFind.IsEnabled = $true; $ui.AuditRec.IsEnabled = $true; $ui.StartStop.IsEnabled = $true
        $ui.AuditKind.SelectedItem = 'Text'; Import-AuditRecordings
    }
})
$ui.AuditScanText.add_Click({
    if ($script:session -or -not $script:auditDir -or $textTimer.IsEnabled -or $auditTimer.IsEnabled) { return }
    $frames = @(Get-PantheonTextFrames -Dir $script:auditDir)
    if (-not $frames.Count) { Show-TrainerMessage 'This recording has no whole frames left to read (its frames were deleted and nothing was kept).'; return }
    $hasT = @($script:auditSamples | Where-Object { $_.Type -eq 'text' }).Count
    $msg = 'Read {0} frames for text? It takes about {1} minutes in the background; the window stays usable.' -f $frames.Count, [Math]::Max(1, [Math]::Ceiling($frames.Count * 0.4 / 60))
    if ($hasT) { $msg += ' The text pictures are made afresh; answers you gave stay saved but may no longer match the boxes.' }
    if ((Show-TrainerQuestion $msg) -ne 'Yes') { return }
    $script:textScan = [hashtable]::Synchronized(@{ Done = 0; Total = $frames.Count; Kept = 0; Finished = $false })
    Start-Background 'text scan' 'param($d, $p) try { $s = New-PantheonTextScan -Dir $d; $p.Total = $s.Total; while (-not (Step-PantheonTextScan -Scan $s -Count 1)) { $p.Done = $s.Done; $p.Kept = $s.Kept }; $p.Done = $s.Done; $p.Kept = $s.Kept } finally { $p.Finished = $true }' @($script:auditDir, $script:textScan)
    $ui.AuditScanText.IsEnabled = $false; $ui.AuditFind.IsEnabled = $false; $ui.AuditRec.IsEnabled = $false; $ui.StartStop.IsEnabled = $false; $ui.AuditBar.Value = 0
    $textTimer.Start()
})
$ui.AuditOpenFrame.add_Click({ if ($script:auditSample -and (Test-Path -LiteralPath $script:auditSample.Frame)) { Open-TrainerPath $script:auditSample.Frame } })
$auditTimer = New-Object Windows.Threading.DispatcherTimer
$auditTimer.Interval = [TimeSpan]::FromMilliseconds(250)
$auditTimer.add_Tick({
    # The scan runs in the background; this shows how far it got.
    $x = $script:auditExport
    $ui.AuditBar.Value = $(if ($x.Total) { $x.Done / $x.Total } else { 0 })
    $ui.AuditSampleInfo.Text = 'Finding numbers: {0} of {1} frames, {2} pictures with numbers so far (the window stays usable).' -f $x.Done, $x.Total, $x.NumberSamples
    if ($x.Finished) {
        $auditTimer.Stop(); $script:auditExport = $null
        $ui.AuditFind.IsEnabled = $true; $ui.AuditRec.IsEnabled = $true; $ui.StartStop.IsEnabled = $true
        Import-AuditRecordings
    }
})
$ui.AuditFind.add_Click({
    if ($script:session -or -not $script:auditDir -or $auditTimer.IsEnabled -or $textTimer.IsEnabled) { return }
    if (-not @(Get-ChildItem -LiteralPath (Join-Path $script:auditDir 'frames') -Filter *.png -File -ErrorAction SilentlyContinue | Where-Object { $_.BaseName -match '^\d{13}$' }).Count) { Show-TrainerMessage 'This recording has no frames left to read (they were deleted), so its numbers stay as they are.'; return }
    if (@($script:auditSamples | Where-Object { $_.Type -ne 'text' }).Count) {
        $answer = Show-TrainerQuestion 'Find the numbers in this recording again? The pictures and readings are made afresh; answers you gave stay saved but may no longer match the boxes.'
        if ($answer -ne 'Yes') { return }
    }
    $script:auditExport = [hashtable]::Synchronized(@{ Done = 0; Total = 0; NumberSamples = 0; Finished = $false })
    Start-Background 'number scan' 'param($d, $p) try { $x = New-PantheonNumberExport -Dir $d; $p.Total = $x.Total; while (-not (Step-PantheonNumberExport -Export $x -Count 2)) { $p.Done = $x.Done; $p.NumberSamples = $x.NumberSamples }; $p.Done = $x.Done; $p.NumberSamples = $x.NumberSamples } finally { $p.Finished = $true }' @($script:auditDir, $script:auditExport)
    $script:auditSamples = @(); $ui.AuditSamples.ItemsSource = $null; Show-AuditSample $null
    $ui.AuditFind.IsEnabled = $false; $ui.AuditRec.IsEnabled = $false; $ui.StartStop.IsEnabled = $false; $ui.AuditBar.Value = 0
    $auditTimer.Start()
})
$ui.Tabs.add_SelectionChanged({
    param($sender, $e)
    if ($e.OriginalSource -ne $ui.Tabs) { return }
    if ($ui.Tabs.SelectedItem -eq $ui.AuditTab -and -not $auditTimer.IsEnabled -and -not ($textTimer -and $textTimer.IsEnabled)) { Import-AuditRecordings }
})

# ---------- Readers (plan 15 step 2: H1 Invigoration with its gold set; wave G, 2026-12-18: H4 relic rewards, H5 rivens) ----------
$script:readerReads = @{}; $script:readerFile = ''; $script:readerKey = 'invigoration'
Register-ZoomView 'reader' $ui.ReaderScroll $ui.ReaderZoom $ui.ReaderPicture $ui.ReaderZoomText
# Each reader: its gold folder's name, its screen in the context watcher's labels, its field name and target.
$script:readerKinds = [ordered]@{
    'H1 Invigoration offers' = @{ Key = 'invigoration'; Screen = 'Helminth: Invigoration'; Target = 'every field right on 99% of readings'; Hint = 'open Helminth > Invigoration while recording' }
    'H4 Relic rewards' = @{ Key = 'relic'; Screen = 'Relic rewards'; Target = 'the four names right on 99% of readings'; Hint = 'record while a relic opens (the reward screen after a fissure)' }
    'H5 Riven' = @{ Key = 'riven'; Screen = 'Riven'; Target = 'every stat exact on 98% of readings'; Hint = 'in Mods, pick a riven while recording' }
}
$ui.ReaderPick.ItemsSource = @($script:readerKinds.Keys); $ui.ReaderPick.SelectedIndex = 0
function Get-ReaderKind { $k = [string]$ui.ReaderPick.SelectedItem; if (-not $k -or -not $script:readerKinds.Contains($k)) { $k = 'H1 Invigoration offers' }; return $script:readerKinds[$k] }
$ui.ReaderPick.add_SelectionChanged({ $kind = Get-ReaderKind; if ($kind.Key -ne $script:readerKey) { $script:readerKey = $kind.Key; $script:readerReads = @{}; $script:readerFile = ''; Import-Readers } })
# The text answer of H4 and H5: rewards one per line; a riven's weapon, then "label | number" per stat.
function ConvertTo-ReaderAnswerText($e, $r) {
    if ($script:readerKey -eq 'relic') {
        if ($e -and $e.PSObject.Properties['rewards'] -and $e.labelled -and -not $e.notThisScreen) { return (@($e.rewards) -join [Environment]::NewLine) }
        return (@($r.Rewards | ForEach-Object { $_.Name }) -join [Environment]::NewLine)
    }
    if ($e -and $e.PSObject.Properties['stats'] -and $e.labelled -and -not $e.notThisScreen) { return (@([string]$e.weapon) + @(@($e.stats) | ForEach-Object { $_.label + ' | ' + ([double]$_.number).ToString([Globalization.CultureInfo]::InvariantCulture) })) -join [Environment]::NewLine }
    return (@([string]$r.Weapon) + @(@($r.Stats) | ForEach-Object { $_.Label + ' | ' + $(if ($null -ne $_.Number) { ([double]$_.Number).ToString([Globalization.CultureInfo]::InvariantCulture) } else { '?' }) })) -join [Environment]::NewLine
}
function ConvertFrom-ReaderAnswerText([string]$Text) {
    $rows = @(([string]$Text) -split '\r?\n' | ForEach-Object { $_.Trim() } | Where-Object { $_ })
    if ($script:readerKey -eq 'relic') { return @{ rewards = $rows } }
    $stats = @($rows | Select-Object -Skip 1 | ForEach-Object {
        $pp = $_ -split '\|'; if ($pp.Count -ne 2) { throw ('Write each stat as: label | number (not "' + $_ + '")') }
        $n = 0.0; if (-not [double]::TryParse($pp[1].Trim().TrimStart('x', 'X').TrimEnd('%'), [Globalization.NumberStyles]::Float, [Globalization.CultureInfo]::InvariantCulture, [ref]$n)) { throw ('Not a number: ' + $pp[1]) }
        @{ label = $pp[0].Trim(); number = $n } })
    return @{ weapon = $(if ($rows.Count) { $rows[0] } else { '' }); stats = $stats }
}
function Get-ReaderRows { @(1..4 | ForEach-Object { @{ F = $ui[('ReaderF' + $_)]; O = $ui[('ReaderO' + $_)]; U = $ui[('ReaderU' + $_)] } }) }
function Import-Readers {
    $kind = Get-ReaderKind; $script:readerKey = $kind.Key
    $h1 = $script:readerKey -eq 'invigoration'
    $ui.ReaderOffers.Visibility = $(if ($h1) { 'Visible' } else { 'Collapsed' }); $ui.ReaderAnswer.Visibility = $(if ($h1) { 'Collapsed' } else { 'Visible' })
    $ui.ReaderAnswerLabel.Text = $(switch ($script:readerKey) { 'relic' { 'REWARDS, ONE PER LINE, LEFT TO RIGHT' } 'riven' { 'WEAPON, THEN EACH STAT: LABEL | NUMBER' } default { 'OFFERS (FRAME, OFFENCE, UTILITY)' } })
    # (These lists come back whole: unwrapped with [string[]], not @(), or each would show as a single entry.)
    $names = @([string[]](Get-PantheonWarframeNames -Root $root) | Sort-Object)
    $off = @('') + [string[]](Get-PantheonInvigorationPools 'Offence'); $uti = @('') + [string[]](Get-PantheonInvigorationPools 'Utility')
    foreach ($r in (Get-ReaderRows)) { $r.F.ItemsSource = @('') + $names; $r.O.ItemsSource = $off; $r.U.ItemsSource = $uti }
    $lab = Get-PantheonReaderLabels -Root $root -Reader $script:readerKey
    $sel = $script:readerFile
    $ui.ReaderShots.ItemsSource = @(foreach ($k in $lab.Keys) { $e = $lab[$k]; $x = New-Object PantheonTrainer.AuditEntry; $x.Data = $k
        $what = $(switch ($script:readerKey) { 'relic' { if ($e.PSObject.Properties['rewards']) { @($e.rewards).Count } else { 0 }; ' rewards' } 'riven' { if ($e.PSObject.Properties['weapon']) { [string]$e.weapon } } default { @($e.offers).Count; ' offers' } }) -join ''
        $x.Label = '{0}  {1}' -f $(if (-not $e.labelled) { 'not labelled' } elseif ($e.notThisScreen) { 'not this screen' } else { 'gold, ' + $what }), [string]$e.from; $x })
    $pick = @(@($ui.ReaderShots.ItemsSource) | Where-Object { $_.Data -eq $sel }) + @(@($ui.ReaderShots.ItemsSource))
    if ($pick.Count) { $ui.ReaderShots.SelectedItem = $pick[0] } else { $ui.ReaderPicture.Source = $null; $ui.ReaderAnswer.Text = ''; $ui.ReaderReading.Text = 'No screenshots yet: ' + $kind.Hint + ' and press Add from recordings, or press Add screenshots... (any resolution).' }
    Show-ReaderScore
}
function Show-ReaderScore {
    $lab = Get-PantheonReaderLabels -Root $root -Reader $script:readerKey
    $n = @($lab.Keys).Count; $gold = @($lab.Keys | Where-Object { $lab[$_].labelled -and -not $lab[$_].notThisScreen }).Count
    $ui.ReaderScore.Text = '{0} screenshots, {1} labelled as gold. Target: {2}.' -f $n, $gold, (Get-ReaderKind).Target
    if ($script:readerKey -eq 'invigoration') { $ui.ReaderScore.Text += Get-ReaderWeekText }
}
function Get-ReaderWeekText {
    # The week's offers from its screenshots (yours where labelled, else the reader's).
    try {
        $wk = @(Get-PantheonInvigorationWeek -Root $root -Readings $script:readerReads)
        if ($wk.Count) { return '  Week of {0:ddd d MMM}: {1}.' -f $wk[0].Week, ((@($wk[0].Offers) | ForEach-Object { '{0} ({1} / {2}){3}' -f $_.Frame, $(if ($_.Offence) { $_.Offence } else { '?' }), $(if ($_.Utility) { $_.Utility } else { '?' }), $(if ($_.From -eq 'reader') { ' read' } else { '' }) }) -join '; ') + $(if (@($wk[0].Offers).Count -lt 3) { ' - select the other frames for the rest' } else { '' }) }
    } catch { }
    return ''
}
function Show-ReaderShot([string]$file) {
    $script:readerFile = $file
    $ui.ReaderSaved.Text = ''
    $p = Join-Path (Get-PantheonReaderGoldFolder $root $script:readerKey) $file
    if (-not (Test-Path -LiteralPath $p)) { $ui.ReaderPicture.Source = $null; $ui.ReaderReading.Text = 'The picture is missing.'; return }
    if ($script:readerKey -ne 'invigoration') { Show-ReaderShotText $file $p; return }
    $b = Read-PantheonBitmapCopy -Path $p
    try {
        if (-not $script:readerReads.ContainsKey($file)) { $script:readerReads[$file] = Read-PantheonInvigoration -Bitmap $b -Root $root }
        $r = $script:readerReads[$file]
        $g = [System.Drawing.Graphics]::FromImage($b); $pen = New-Object System.Drawing.Pen([System.Drawing.Color]::FromArgb(217, 163, 54), [float][Math]::Max(2, $b.Width / 640))
        foreach ($o in $r.Offers) { $g.DrawRectangle($pen, [int]$o.Box[0] - 4, [int]$o.Box[1] - 4, [int]$o.Box[2] + 8, [int]$o.Box[3] + 8) }
        $pen.Dispose(); $g.Dispose()
        $ui.ReaderPicture.Source = ConvertTo-AuditImage $b
        Set-ZoomFit $script:zoomViews['reader'] $b.Width $b.Height
    } finally { $b.Dispose() }
    $e = (Get-PantheonReaderLabels -Root $root -Reader 'invigoration')[$file]
    $src = if ($e -and $e.labelled -and -not $e.notThisScreen) { @($e.offers | ForEach-Object { [pscustomobject]@{ Frame = [string]$_.frame; Offence = [string]$_.offence; Utility = [string]$_.utility } }) } else { @($r.Offers) }
    $rows = Get-ReaderRows
    for ($i = 0; $i -lt 4; $i++) { $o = if ($i -lt $src.Count) { $src[$i] } else { $null }; $rows[$i].F.Text = $(if ($o) { $o.Frame } else { '' }); $rows[$i].O.SelectedItem = $(if ($o) { $o.Offence } else { '' }); $rows[$i].U.SelectedItem = $(if ($o) { $o.Utility } else { '' }) }
    $ui.ReaderReading.Text = ('Read ({0}x{1}): ' -f $r.Width, $r.Height) + $(if ($r.Offers.Count) { (@($r.Offers | ForEach-Object { '{0} - {1} / {2} ({3:P0})' -f $_.Frame, $(if ($_.Offence) { $_.Offence } else { '?' }), $(if ($_.Utility) { $_.Utility } else { '?' }), $_.Confidence }) -join ';  ') } else { 'no offers found' }) +
        ('.  Confidence {0:P0}.' -f $r.Confidence) + $(if (@($r.Flags).Count) { '  Flags: ' + (@($r.Flags) -join '; ') + '.' } else { '' }) + $(if ($e -and $e.labelled) { '  Your answer is saved (shown on the right).' } else { '  Not labelled yet: check the offers on the right and save.' })
}
function Show-ReaderShotText([string]$file, [string]$p) {
    # H4 and H5: the reading on the picture (the rewards marked), and the answer as text (yours when saved).
    $b = Read-PantheonBitmapCopy -Path $p
    try {
        if (-not $script:readerReads.ContainsKey($file)) { $script:readerReads[$file] = $(if ($script:readerKey -eq 'relic') { Read-PantheonRelicRewards -Bitmap $b -Root $root } else { Read-PantheonRiven -Bitmap $b -Root $root }) }
        $r = $script:readerReads[$file]
        if ($script:readerKey -eq 'relic') {
            $g = [System.Drawing.Graphics]::FromImage($b); $pen = New-Object System.Drawing.Pen([System.Drawing.Color]::FromArgb(217, 163, 54), [float][Math]::Max(2, $b.Width / 640)); $u = [int][Math]::Max(12, $b.Height / 40)
            foreach ($w in @($r.Rewards)) { $g.DrawRectangle($pen, [int]$w.X - 6 * $u, [int]$w.Y - $u, 12 * $u, 3 * $u) }
            $pen.Dispose(); $g.Dispose()
        }
        $ui.ReaderPicture.Source = ConvertTo-AuditImage $b
        Set-ZoomFit $script:zoomViews['reader'] $b.Width $b.Height
    } finally { $b.Dispose() }
    $e = (Get-PantheonReaderLabels -Root $root -Reader $script:readerKey)[$file]
    $ui.ReaderAnswer.Text = ConvertTo-ReaderAnswerText $e $r
    $what = $(if ($script:readerKey -eq 'relic') { if (@($r.Rewards).Count) { (@($r.Rewards | ForEach-Object { '{0} ({1:P0})' -f $_.Name, $_.Confidence }) -join ';  ') } else { 'no rewards found' } }
        else { if ($r.Found) { '{0} {1}{2}: {3}{4}' -f $r.Weapon, $r.Word, $(if ($r.NameOk -eq $false) { ' (word not of its buffs)' } else { '' }), (@($r.Stats | ForEach-Object { '{0} {1}{2}' -f $_.Number, $_.Label, $(if ($_.Curse) { ' (curse)' } else { '' }) }) -join ', '), $(if ($null -ne $r.Rank) { '; rank ' + $r.Rank } else { '' }) } elseif ($r.PSObject.Properties['Veiled'] -and $r.Veiled) { 'a veiled riven' } else { 'no riven found' } })
    $ui.ReaderReading.Text = ('Read ({0}x{1}): ' -f $r.Width, $r.Height) + $what + ('.  Confidence {0:P0}.' -f $r.Confidence) + $(if (@($r.Flags).Count) { '  Flags: ' + (@($r.Flags) -join '; ') + '.' } else { '' }) + $(if ($e -and $e.labelled) { '  Your answer is saved (shown on the right).' } else { '  Not labelled yet: check the answer on the right and save.' })
}
$ui.ReaderShots.add_SelectionChanged({ if ($ui.ReaderShots.SelectedItem) { Show-ReaderShot $ui.ReaderShots.SelectedItem.Data } })
$ui.ReaderFit.add_Click({ if ($ui.ReaderPicture.Source) { Set-ZoomFit $script:zoomViews['reader'] $ui.ReaderPicture.Source.PixelWidth $ui.ReaderPicture.Source.PixelHeight } })
function Move-ReaderNext { $i = $ui.ReaderShots.SelectedIndex; Import-Readers; if ($i + 1 -lt $ui.ReaderShots.Items.Count) { $ui.ReaderShots.SelectedIndex = $i + 1 } elseif ($ui.ReaderShots.Items.Count) { $ui.ReaderShots.SelectedIndex = [Math]::Min($i, $ui.ReaderShots.Items.Count - 1) } }
$ui.ReaderSave.add_Click({
    if (-not $script:readerFile) { return }
    if ($script:readerKey -ne 'invigoration') {
        try { Set-PantheonScreenReaderGold -Root $root -Reader $script:readerKey -File $script:readerFile -Answer (ConvertFrom-ReaderAnswerText $ui.ReaderAnswer.Text) } catch { $ui.ReaderSaved.Foreground = $gold; $ui.ReaderSaved.Text = $_.Exception.Message; return }
        $ui.ReaderSaved.Foreground = $green; $ui.ReaderSaved.Text = 'Saved as gold.'
        Move-ReaderNext; return
    }
    $offers = @(foreach ($r in (Get-ReaderRows)) { $f = ([string]$r.F.Text).Trim(); if ($f) { [pscustomobject]@{ Frame = $f; Offence = [string]$r.O.SelectedItem; Utility = [string]$r.U.SelectedItem } } })
    try { Set-PantheonInvigorationGold -Root $root -File $script:readerFile -Offers $offers } catch { $ui.ReaderSaved.Foreground = $gold; $ui.ReaderSaved.Text = $_.Exception.Message + ' (pick the name from the list)'; return }
    $ui.ReaderSaved.Foreground = $green; $ui.ReaderSaved.Text = 'Saved as gold: {0} offers.' -f $offers.Count
    Move-ReaderNext
})
$ui.ReaderNotScreen.add_Click({ if ($script:readerFile) { if ($script:readerKey -eq 'invigoration') { Set-PantheonInvigorationGold -Root $root -File $script:readerFile -NotThisScreen } else { Set-PantheonScreenReaderGold -Root $root -Reader $script:readerKey -File $script:readerFile -NotThisScreen }; Move-ReaderNext } })
$ui.ReaderRemove.add_Click({
    if (-not $script:readerFile) { return }
    $lab = Get-PantheonReaderLabels -Root $root -Reader $script:readerKey; $lab.Remove($script:readerFile); Save-PantheonReaderLabels -Root $root -Reader $script:readerKey -Labels $lab
    Remove-Item -LiteralPath (Join-Path (Get-PantheonReaderGoldFolder $root $script:readerKey) $script:readerFile) -Force -ErrorAction SilentlyContinue
    $script:readerReads.Remove($script:readerFile); $script:readerFile = ''; Import-Readers
})
$ui.ReaderAddFiles.add_Click({
    $files = @(Select-TrainerFiles ('Screenshots for ' + [string]$ui.ReaderPick.SelectedItem) 'Screenshots (*.png;*.jpg;*.jpeg;*.bmp)|*.png;*.jpg;*.jpeg;*.bmp')
    if (-not $files.Count) { return }
    $n = 0; foreach ($f in $files) { if (Add-PantheonReaderGold -Root $root -Reader $script:readerKey -Path $f -Source 'file') { $n++ } }
    Import-Readers; $ui.ReaderSaved.Foreground = $green; $ui.ReaderSaved.Text = '{0} screenshots added ({1} were there already).' -f $n, ($files.Count - $n)
})
$ui.ReaderAddRec.add_Click({
    # Whole frames of the recordings whose screen you labelled (or the watcher guessed) as this reader's screen.
    $want = (Get-ReaderKind).Screen
    $n = 0; $seen = 0
    foreach ($x in @(Get-PantheonScreenSamples -Root $root | Where-Object { ($_.Reviewed -and $_.Label -eq $want) -or (-not $_.Reviewed -and $_.Guess -eq $want) })) {
        $seen++; $fp = Get-PantheonScreenFramePath -Root $root -Sample $x
        if ($fp -and $fp -ne $x.Image -and (Test-Path -LiteralPath $fp)) { if (Add-PantheonReaderGold -Root $root -Reader $script:readerKey -Path $fp -Source ('recording ' + $x.Rec)) { $n++ } }
    }
    Import-Readers
    $ui.ReaderSaved.Foreground = $(if ($n) { $green } else { $gold })
    $ui.ReaderSaved.Text = $(if ($seen) { '{0} frames added from {1} "{2}" screen pictures.' -f $n, $seen, $want } else { 'No "' + $want + '" screens in your recordings yet: ' + (Get-ReaderKind).Hint + ' (then label it in Screens), or add screenshots.' })
})
$ui.ReaderMeasure.add_Click({
    $ui.ReaderScore.Text = 'Measuring on the gold set (in the background)...'
    if ($script:readerKey -ne 'invigoration') { Start-Background 'reader measure' 'param($r, $known, $k) Measure-PantheonScreenReader -Root $r -Reader $k -Readings $known' @($root, $script:readerReads, $script:readerKey) { param($m, $err) if ($err -or -not $m) { $ui.ReaderScore.Text = 'Not available: ' + $err } else { Show-ReaderMeasure $m } }; return }
    Start-Background 'reader measure' 'param($r, $known) Measure-PantheonInvigorationReader -Root $r -Readings $known' @($root, $script:readerReads) { param($m, $err) if ($err -or -not $m) { $ui.ReaderScore.Text = 'Not available: ' + $err } else { Show-ReaderMeasure $m } }
})
function Show-ReaderMeasure($m) {
    foreach ($k in $m.Readings.Keys) { $script:readerReads[$k] = $m.Readings[$k] }
    if (-not $m.Shots) { $ui.ReaderScore.Text = 'Nothing to measure yet: label some screenshots as gold first.'; return }
    $fr = New-PantheonFieldResult -Field ([string]$ui.ReaderPick.SelectedItem) -Pred @($m.Pred)
    $conf = @($m.Pred | Where-Object { $_.Confident }); $cr = @($conf | Where-Object { $_.Right }).Count
    $ui.ReaderScore.Text = ('{0} gold screenshots: fields right {1} of {2} ({3:P1}), every field right on {4} of {0}; confident fields right {5} of {6}. Proven {7:P0} against the {9:P0} target{8}' -f $m.Shots, $m.Right, $m.Fields, $(if ($m.Fields) { $m.Right / $m.Fields } else { 0 }), $m.AllRight, $cr, $conf.Count, $fr.Low, $(if ($fr.Why) { ' - ' + $fr.Why + '.' } else { ' - at baseline.' }), $fr.Target)
    if ($script:readerKey -eq 'invigoration') { $ui.ReaderScore.Text += Get-ReaderWeekText }
}
$ui.Tabs.add_SelectionChanged({ param($sender, $e) if ($e.OriginalSource -eq $ui.Tabs -and $ui.Tabs.SelectedItem -eq $ui.ReadersTab) { Import-Readers } })

# ---------- Snapshots (docs/planning/16-labelled-snapshots.md) ----------
# One whole screenshot of a menu, labelled as it is taken (menu, layout, picks, display settings), then audited at
# once: the reader's fields are corrected and missed ones are marked by dragging on the picture. The key is read by
# asking Windows whether it is down (Vision.KeyDown) while "Watch for the key" is on, and counts only while Warframe is
# the window in front; the picture is the game window's own (PrintWindow). Nothing is sent to the game.
if (-not ('PantheonTrainer.SnapField' -as [type])) {
    Add-Type -ReferencedAssemblies WindowsBase, PresentationCore, PresentationFramework, System.Xaml -TypeDefinition @'
namespace PantheonTrainer {
    // One field of a snapshot in the Snapshots tab's list (a typed class so WPF can bind its boxes both ways).
    public class SnapField : System.ComponentModel.INotifyPropertyChanged {
        public event System.ComponentModel.PropertyChangedEventHandler PropertyChanged;
        // Tells the window to show this row again (its box or cut-out changed).
        public void Changed() { var h = PropertyChanged; if (h != null) h(this, new System.ComponentModel.PropertyChangedEventArgs("")); }
        public string Index { get; set; }
        public string Kind { get; set; }
        public string Name { get; set; }
        public string Says { get; set; }
        public string Read { get; set; }
        public string ReadText { get; set; }
        public string Origin { get; set; }
        public string Swatch { get; set; }
        public string[] Kinds { get; set; }
        public int X { get; set; }
        public int Y { get; set; }
        public int W { get; set; }
        public int H { get; set; }
        public bool Carried { get; set; }
        // What the layout map proposed for this field (kept so the layout is scored apart from the reading).
        public bool Placed { get; set; }
        public string LayoutName { get; set; }
        public string LayoutSays { get; set; }
        // The field cut from the picture, shown enlarged above its text (PicW x PicH on screen).
        public System.Windows.Media.ImageSource Picture { get; set; }
        public double PicW { get; set; }
        public double PicH { get; set; }
        // Where the box lies on that cut-out (its outline is drawn over it).
        public System.Windows.Thickness BoxAt { get; set; }
        public double BoxW { get; set; }
        public double BoxH { get; set; }
    }
}
'@
}
foreach ($n in 'SnapSlim', 'SnapSlimNow', 'SnapTab', 'SnapNeed', 'SnapCoverage', 'SnapScreen', 'SnapLayout', 'SnapChosen', 'SnapUseNeed', 'SnapDisplay', 'SnapKey', 'SnapArm', 'SnapStatus', 'SnapList', 'SnapFit', 'SnapZoomText', 'SnapInfo', 'SnapScroll', 'SnapZoomHost', 'SnapZoom',
    'SnapPicture', 'SnapCanvas', 'SnapBand', 'SnapSaved', 'SnapDone', 'SnapSave', 'SnapRedraw', 'SnapRemoveField', 'SnapReadAgain', 'SnapDelete', 'SnapFields') { $ui[$n] = $window.FindName($n) }
$script:snapPlan = Get-PantheonSnapshotPlan
$script:snapId = ''; $script:snapSrc = $null; $script:snapDrag = $null; $script:snapPan = $null; $script:snapPicFor = ''; $script:snapKeyWas = $true; $script:snapLoading = $false; $script:snapLoaded = $false; $script:snapFitFor = ''; $script:snapReadId = ''
$snapColour = @{ reader = '#D9A336'; owner = '#C080FF'; layout = '#5FB7C9'; off = '#6A6480' }
$snapKinds = [string[]]@($script:snapPlan.fieldKinds)
Register-ZoomView 'snap' $ui.SnapScroll $ui.SnapZoom $ui.SnapPicture $ui.SnapZoomText
$ui.SnapScreen.ItemsSource = [string[]]@($script:snapPlan.menus | Sort-Object rank | ForEach-Object { [string]$_.screen })
$ui.SnapKey.ItemsSource = [string[]]@($script:snapPlan.keys | ForEach-Object { [string]$_.name }); $ui.SnapKey.SelectedIndex = 0
function Add-SnapPick($panel, [string]$name, [string[]]$values, [string]$value, [string]$hint) {
    # A small labelled control for one variable: a list when it has set values, else a text box. Its Tag is the name.
    $tb = New-Object Windows.Controls.TextBlock; $tb.Text = $name; $tb.Foreground = $dim; $tb.VerticalAlignment = 'Center'; $tb.Margin = '0,0,6,8'
    if ($values -and $values.Count) { $c = New-Object Windows.Controls.ComboBox; $c.ItemsSource = $values; $c.SelectedItem = $(if ($value -in $values) { $value } else { $values[0] }); $c.MinWidth = 80 }
    else { $c = New-Object Windows.Controls.TextBox; $c.Text = $value; $c.Width = 90; $c.Padding = '4,2'; $c.Background = $brush.ConvertFromString('#24203A'); $c.Foreground = $text; $c.BorderBrush = $brush.ConvertFromString('#3A3456'); $c.CaretBrush = $text }
    $c.Tag = $name; $c.Margin = '0,0,12,8'; if ($hint) { $c.ToolTip = $hint }
    # (Name and control in one piece, so a line break never parts them.)
    $pair = New-Object Windows.Controls.StackPanel; $pair.Orientation = 'Horizontal'
    [void]$pair.Children.Add($tb); [void]$pair.Children.Add($c); [void]$panel.Children.Add($pair)
}
function Get-SnapPicks($panel) {
    $h = [ordered]@{}
    foreach ($pair in $panel.Children) { foreach ($c in $pair.Children) { if ($c.Tag) { $h[[string]$c.Tag] = $(if ($c -is [Windows.Controls.ComboBox]) { [string]$c.SelectedItem } else { ([string]$c.Text).Trim() }) } } }
    return $h
}
function Show-SnapChosen($chosen = $null) {
    $ui.SnapChosen.Children.Clear()
    $lay = Get-PantheonSnapshotLayout -Screen ([string]$ui.SnapScreen.SelectedItem) -Layout ([string]$ui.SnapLayout.SelectedItem)
    if (-not $lay) { return }
    foreach ($c in $lay.Chosen) { $cn = [string]$c.name; Add-SnapPick $ui.SnapChosen $cn ([string[]]@($c.values)) $(if ($chosen -and $chosen.Contains($cn)) { [string]$chosen[$cn] } else { '' }) '' }
}
function Show-SnapDisplay($display = $null) {
    if (-not $display) { $display = Get-PantheonSnapshotDisplay -Root $root }
    $ui.SnapDisplay.Children.Clear()
    foreach ($v in $script:snapPlan.display) {
        $vn = [string]$v.name
        $vals = if ($v.PSObject.Properties['values']) { [string[]]@($v.values) } else { [string[]]@() }
        Add-SnapPick $ui.SnapDisplay $vn $vals $(if ($display.Contains($vn)) { [string]$display[$vn] } else { [string]$v.default }) $(if ($v.PSObject.Properties['hint']) { [string]$v.hint } else { '' })
    }
}
function Set-SnapLabel([string]$screen, [string]$layout, $chosen = $null) {
    $script:snapLoading = $true
    try {
        $ui.SnapScreen.SelectedItem = $screen
        $m = @($script:snapPlan.menus | Where-Object { $_.screen -eq $screen }) | Select-Object -First 1
        $ui.SnapLayout.ItemsSource = [string[]]@($(if ($m) { $m.layouts | ForEach-Object { [string]$_.name } }))
        $ui.SnapLayout.SelectedItem = $layout
        if ($ui.SnapLayout.SelectedIndex -lt 0 -and $ui.SnapLayout.Items.Count) { $ui.SnapLayout.SelectedIndex = 0 }
    } finally { $script:snapLoading = $false }
    Show-SnapChosen $chosen
}
$ui.SnapScreen.add_SelectionChanged({ if (-not $script:snapLoading) { Set-SnapLabel ([string]$ui.SnapScreen.SelectedItem) '' } })
$ui.SnapLayout.add_SelectionChanged({ if (-not $script:snapLoading) { Show-SnapChosen } })
function Show-SnapNeed {
    # What the dataset needs next, top down through the plan, and how far along it is.
    $nd = Get-PantheonSnapshotNeeds -Root $root; $script:snapNeeds = $nd
    $x = $nd.Next
    if (-not $x) { $ui.SnapNeed.Text = 'Every layout in the plan has its snapshots.' }
    elseif ($x.Audit) { $ui.SnapNeed.Text = '{0} / {1}: a snapshot is waiting. Check its fields and save it as done.' -f $x.Screen, $x.Layout }
    else { $ui.SnapNeed.Text = '{0} / {1} ({2} of {3} done). {4}' -f $x.Screen, $x.Layout, $x.Done, $x.Wanted, $x.How }
    $full = @($nd.Rows | Where-Object { $_.Done -ge $_.Wanted }).Count
    $t = '{0} snapshots, {1} done. Layouts with enough: {2} of {3}.' -f $nd.Snapshots, $nd.Audited, $full, $nd.Rows.Count
    $seen = @($nd.Rows | Where-Object { $_.Confidence -ge 0 })
    if ($seen.Count) { $t += '  Reader right so far: ' + ((@($seen | Select-Object -First 6) | ForEach-Object { '{0} / {1} {2:P0}' -f $_.Screen, $_.Layout, $_.Confidence }) -join '; ') + '.' }
    $ui.SnapCoverage.Text = $t
}
function ConvertTo-SnapImage([System.Drawing.Bitmap]$b) {
    # (BMP, not PNG: a whole frame is redrawn when a field is picked, and PNG takes several times longer.)
    $ms = New-Object System.IO.MemoryStream
    $b.Save($ms, [System.Drawing.Imaging.ImageFormat]::Bmp); $ms.Position = 0
    $bi = New-Object Windows.Media.Imaging.BitmapImage
    $bi.BeginInit(); $bi.StreamSource = $ms; $bi.CacheOption = 'OnLoad'; $bi.EndInit(); $bi.Freeze(); $ms.Dispose()
    return $bi
}
function Update-SnapBoxes {
    # Each field's box and number, drawn over the picture as lines that stay thin on screen at every zoom (one
    # pixel; two for the picked field; Not text in grey).
    $cv = $ui.SnapCanvas
    for ($i = $cv.Children.Count - 1; $i -ge 0; $i--) { if ($cv.Children[$i] -ne $ui.SnapBand) { $cv.Children.RemoveAt($i) } }
    $src = $script:snapSrc
    if (-not $src -or -not $ui.SnapPicture.Source -or -not ($ui.SnapPicture.Width -gt 0)) { return }
    $k = $ui.SnapPicture.Width / $src.Width; $z = [Math]::Max(0.05, $ui.SnapZoom.ScaleX)
    $ui.SnapBand.StrokeThickness = 1.5 / $z
    $picked = $ui.SnapFields.SelectedItem
    foreach ($r in @($ui.SnapFields.ItemsSource)) {
        $col = $brush.ConvertFromString($(if ($r.Kind -eq 'Not text') { $snapColour.off } else { $r.Swatch }))
        $t = $(if ($picked -eq $r) { 2.0 } else { 1.0 }) / $z
        $bx = New-Object Windows.Shapes.Rectangle; $bx.Stroke = $col; $bx.StrokeThickness = $t
        # (The line lies just outside the field, so it never covers the text.)
        $bx.Width = $r.W * $k + 2 * $t; $bx.Height = $r.H * $k + 2 * $t
        [Windows.Controls.Canvas]::SetLeft($bx, $r.X * $k - $t); [Windows.Controls.Canvas]::SetTop($bx, $r.Y * $k - $t)
        [void]$cv.Children.Add($bx)
        $tb = New-Object Windows.Controls.TextBlock; $tb.Text = $r.Index; $tb.Foreground = $col; $tb.FontWeight = 'Bold'; $tb.FontSize = [Math]::Max(0.5, $(if ($picked -eq $r) { 13.0 } else { 10.0 }) / $z)
        $top = $r.Y * $k - $t - $tb.FontSize * 1.35
        [Windows.Controls.Canvas]::SetLeft($tb, $r.X * $k - $t); [Windows.Controls.Canvas]::SetTop($tb, $(if ($top -lt 0) { ($r.Y + $r.H) * $k + $t } else { $top }))
        [void]$cv.Children.Add($tb)
    }
}
function Update-SnapPicture {
    # The whole picture (set once per snapshot) and the fields' boxes over it.
    $src = $script:snapSrc
    if (-not $src) { $ui.SnapPicture.Source = $null; $script:snapPicFor = ''; Update-SnapBoxes; return }
    if ($script:snapPicFor -ne $script:snapId -or -not $ui.SnapPicture.Source) { $ui.SnapPicture.Source = ConvertTo-SnapImage $src; $script:snapPicFor = $script:snapId }
    if ($script:snapFitFor -ne $script:snapId) { Set-ZoomFit $script:zoomViews['snap'] $src.Width $src.Height; $script:snapFitFor = $script:snapId }
    $ui.SnapCanvas.Width = $ui.SnapPicture.Width; $ui.SnapCanvas.Height = $ui.SnapPicture.Height
    Update-SnapBoxes
}
$ui.SnapZoom.add_Changed({ Update-SnapBoxes })
function Set-SnapRowPicture($r) {
    # The field cut from the open snapshot with a little margin, enlarged up to three times (to fit the list).
    $r.Picture = $null; $r.PicW = 0; $r.PicH = 0; $r.BoxW = 0; $r.BoxH = 0
    $src = $script:snapSrc; if (-not $src) { return }
    $cr = New-Object System.Drawing.Rectangle(($r.X - 10), ($r.Y - 5), ($r.W + 20), ($r.H + 10)); $cr.Intersect((New-Object System.Drawing.Rectangle(0, 0, $src.Width, $src.Height)))
    if ($cr.Width -lt 2 -or $cr.Height -lt 2) { return }
    $c = $src.Clone($cr, $src.PixelFormat)
    try { $r.Picture = ConvertTo-AuditImage $c } finally { $c.Dispose() }
    $k = [Math]::Min(3.0, [Math]::Min(320.0 / $cr.Width, 90.0 / $cr.Height))
    $r.PicW = [Math]::Round($cr.Width * $k); $r.PicH = [Math]::Round($cr.Height * $k)
    $r.BoxAt = New-Object Windows.Thickness((($r.X - $cr.X) * $k), (($r.Y - $cr.Y) * $k), 0, 0); $r.BoxW = [Math]::Max(1.0, $r.W * $k); $r.BoxH = [Math]::Max(1.0, $r.H * $k)
}
function Set-SnapFieldBox($r, [int]$x, [int]$y, [int]$w, [int]$h) {
    # Moves or resizes one field's box (kept inside the picture); its cut-out and its outline follow. Not saved yet.
    $src = $script:snapSrc; if (-not $src -or -not $r) { return }
    $w = [Math]::Max(2, [Math]::Min($src.Width, $w)); $h = [Math]::Max(2, [Math]::Min($src.Height, $h))
    $x = [Math]::Max(0, [Math]::Min($src.Width - $w, $x)); $y = [Math]::Max(0, [Math]::Min($src.Height - $h, $y))
    if ($x -eq $r.X -and $y -eq $r.Y -and $w -eq $r.W -and $h -eq $r.H) { return }
    $r.X = $x; $r.Y = $y; $r.W = $w; $r.H = $h
    Set-SnapRowPicture $r; $r.Changed()
    if ($ui.SnapFields.SelectedItem -ne $r) { $ui.SnapFields.SelectedItem = $r } else { Update-SnapBoxes }
    $ui.SnapSaved.Foreground = $dim; $ui.SnapSaved.Text = 'Field {0}: box {1} x {2} at {3}, {4}. Save to keep it.' -f $r.Index, $w, $h, $x, $y
}
function Step-SnapField($r, [string]$what) {
    # The row's size buttons: one pixel wider, narrower, taller or shorter (the top left corner stays).
    if (-not $r) { return }
    switch ($what) {
        'W+' { Set-SnapFieldBox $r $r.X $r.Y ($r.W + 1) $r.H }
        'W-' { Set-SnapFieldBox $r $r.X $r.Y ($r.W - 1) $r.H }
        'H+' { Set-SnapFieldBox $r $r.X $r.Y $r.W ($r.H + 1) }
        'H-' { Set-SnapFieldBox $r $r.X $r.Y $r.W ($r.H - 1) }
    }
}
$ui.SnapFields.AddHandler([Windows.Controls.Primitives.ButtonBase]::ClickEvent, [Windows.RoutedEventHandler]{
    param($sender, $e)
    $b = $e.OriginalSource
    if ($b -isnot [Windows.Controls.Primitives.RepeatButton] -or [string]$b.Tag -notmatch '^[WH][+-]$' -or $b.DataContext -isnot [PantheonTrainer.SnapField]) { return }
    Step-SnapField $b.DataContext ([string]$b.Tag); $e.Handled = $true
})
# Dragging a row's cut-out slides the picture under its box: the box moves the other way on the snapshot.
$ui.SnapFields.add_PreviewMouseLeftButtonDown({
    param($sender, $e)
    $im = $e.OriginalSource
    if ($im -isnot [Windows.Controls.Image] -or [string]$im.Tag -ne 'cut' -or $im.DataContext -isnot [PantheonTrainer.SnapField] -or -not $script:snapSrc) { return }
    $r = $im.DataContext
    $script:snapPan = @{ Row = $r; Image = $im; P = $e.GetPosition($ui.SnapFields); X = $r.X; Y = $r.Y; K = $(if ($r.W -gt 0 -and $r.BoxW -gt 0) { $r.BoxW / $r.W } else { 1.0 }) }
    $ui.SnapFields.SelectedItem = $r
    [void]$im.CaptureMouse(); $e.Handled = $true
})
$ui.SnapFields.add_PreviewMouseMove({
    param($sender, $e)
    $d = $script:snapPan; if (-not $d) { return }
    if ($e.LeftButton -ne 'Pressed') { $d.Image.ReleaseMouseCapture(); $script:snapPan = $null; return }
    $p = $e.GetPosition($ui.SnapFields)
    Set-SnapFieldBox $d.Row ([int][Math]::Round($d.X - ($p.X - $d.P.X) / $d.K)) ([int][Math]::Round($d.Y - ($p.Y - $d.P.Y) / $d.K)) $d.Row.W $d.Row.H
})
$ui.SnapFields.add_PreviewMouseLeftButtonUp({
    param($sender, $e)
    $d = $script:snapPan; if (-not $d) { return }
    $d.Image.ReleaseMouseCapture(); $script:snapPan = $null; $e.Handled = $true
})
function New-SnapRow([int]$n, $f) {
    $r = New-Object PantheonTrainer.SnapField
    $r.Index = [string]$n; $r.Kind = $(if ($f.Kind -in $snapKinds) { [string]$f.Kind } else { 'Label' }); $r.Name = [string]$f.Name; $r.Says = [string]$f.Says; $r.Read = [string]$f.Read; $r.Origin = [string]$f.Origin
    $r.Swatch = $(if ($f.Origin -eq 'reader') { $snapColour.reader } elseif ($f.Origin -eq 'layout') { $snapColour.layout } else { $snapColour.owner }); $r.Kinds = $snapKinds
    $r.Carried = [bool]$(if ($f.PSObject.Properties['Carried']) { $f.Carried } else { $false })
    $r.Placed = [bool]$(if ($f.PSObject.Properties['Placed']) { $f.Placed } else { $false })
    $r.LayoutName = [string]$(if ($f.PSObject.Properties['LayoutName']) { $f.LayoutName } else { '' }); $r.LayoutSays = [string]$(if ($f.PSObject.Properties['LayoutSays']) { $f.LayoutSays } else { '' })
    $r.ReadText = $(if ($f.Origin -eq 'reader') { 'Read: "' + $f.Read + '"' } elseif ($f.Origin -eq 'layout') { 'Found by the layout: the plain reading missed it' } else { 'You marked this: the reader missed it' }) +
        $(if ($r.Placed -and $f.Kind -notin 'Icon or graphic', 'Not text') { '   Placed and named by the layout: check the value.' } else { '' }) + $(if ($r.Carried) { '   Filled in from an earlier snapshot of this menu: check it.' } else { '' })
    $r.X = [int]$f.X; $r.Y = [int]$f.Y; $r.W = [int]$f.W; $r.H = [int]$f.H
    Set-SnapRowPicture $r
    return $r
}
function Set-SnapRows($rows) {
    $list = New-Object 'System.Collections.Generic.List[PantheonTrainer.SnapField]'
    $n = 0; foreach ($r in @($rows)) { if ($r) { $n++; $r.Index = [string]$n; $list.Add($r) } }
    $ui.SnapFields.ItemsSource = $list
}
function Get-SnapLayoutText($m) {
    # The layout's own part of the score (plan 16, section 11), when the snapshot was read with a layout map.
    if ($m.Layout -lt 0) { return '' }
    return ('  Layout: {0} of {1} fields placed under the name they kept ({2:P0}); {3} of {4} values proposed right ({5:P0}).' -f $m.LayoutRight, $m.LayoutFields, $m.Layout, $m.ValueRight, $m.ValueFields, $m.Value)
}
function Show-Snapshot([string]$id) {
    if ($script:snapSrc) { $script:snapSrc.Dispose(); $script:snapSrc = $null }
    $script:snapId = ''
    $s = if ($id) { Get-PantheonSnapshot -Root $root -Id $id } else { $null }
    if (-not $s -or -not (Test-Path -LiteralPath $s.Image)) { Set-SnapRows @(); $ui.SnapPicture.Source = $null; $script:snapPicFor = ''; Update-SnapBoxes; $ui.SnapInfo.Text = $(if ($id) { 'The picture is missing.' } else { '' }); return }
    $script:snapId = $s.Id; $script:snapSrc = Read-PantheonSnapshotPicture -Snapshot $s
    # (Check picture: ticked by itself once the layout has the full pictures it wants; never for one that is a preview already.)
    $row = @($script:snapNeeds.Rows | Where-Object { $_.Screen -eq $s.Screen -and $_.Layout -eq $s.Layout }) | Select-Object -First 1
    $ui.SnapSlim.IsEnabled = -not $s.Preview; $ui.SnapSlim.IsChecked = [bool]($s.Preview -or ($row -and $row.Done -ge $row.Wanted -and -not $s.Done))
    $ui.SnapSlimNow.IsEnabled = [bool]($s.Done -and -not $s.Preview); $ui.SnapReadAgain.IsEnabled = -not $s.Preview
    Set-SnapLabel $s.Screen $s.Layout $s.Chosen
    Show-SnapDisplay $s.Display
    $n = 0; Set-SnapRows @($s.Fields | ForEach-Object { $n++; New-SnapRow $n $_ })
    Update-SnapPicture
    $m = Measure-PantheonSnapshot $s
    $ui.SnapInfo.Text = ('{0} x {1} ({2}), taken {3:d MMM HH:mm:ss}. {4} fields: {5} found by the reader, {6} marked by you.{7}' -f $s.Width, $s.Height, $s.Aspect, [DateTimeOffset]::FromUnixTimeMilliseconds($s.At).LocalDateTime, @($s.Fields).Count, @($s.Fields | Where-Object { $_.Origin -eq 'reader' }).Count, @($s.Fields | Where-Object { $_.Origin -ne 'reader' }).Count,
        ($(if ($s.Preview) { '  Check snapshot: its full picture was dropped, this is the preview enlarged (it cannot be read again).' } else { '' }) +
        $(if ($s.TakenAs) { '  The picture shows this menu, so it is filed here; it was taken as "' + $s.TakenAs + '". Change the menu above and save if that is wrong.' } else { '' }) +
        $(if ($s.Done -and $m.Fields) { ('  Done: the reader had {0} of {1} right ({2:P0}), {3} wrong, {4} missed, {5} not text.' -f $m.Right, $m.Fields, $m.Confidence, $m.Wrong, $m.Missed, $m.False) + (Get-SnapLayoutText $m) } elseif ($s.Done) { '  Done.' } else { '  Not done yet.' })))
}
function Import-Snapshots([string]$select = '') {
    # The list, newest first; $select (or the one that was open) is opened again.
    if (-not $select) { $select = $script:snapId }
    $items = [object[]]@(Get-PantheonSnapshots -Root $root | Sort-Object At -Descending | ForEach-Object {
        [pscustomobject]@{ Label = ('{0:d MMM HH:mm:ss}  {1} / {2}{3}' -f [DateTimeOffset]::FromUnixTimeMilliseconds($_.At).LocalDateTime, $_.Screen, $_.Layout, $(if ($_.Done) { '  (done)' } else { '' })); Data = $_.Id } })
    $script:snapLoading = $true
    try { $ui.SnapList.ItemsSource = $items; $ui.SnapList.SelectedItem = $(@($items | Where-Object { $_.Data -eq $select }) | Select-Object -First 1) } finally { $script:snapLoading = $false }
    Show-Snapshot $(if ($ui.SnapList.SelectedItem) { $ui.SnapList.SelectedItem.Data } else { '' })
}
function Set-SnapToNeed {
    # Closes the open snapshot and sets the label to the next picture needed.
    $script:snapLoading = $true; try { $ui.SnapList.SelectedIndex = -1 } finally { $script:snapLoading = $false }
    Show-Snapshot ''
    Show-SnapDisplay
    $x = if ($script:snapNeeds) { $script:snapNeeds.Next } else { $null }
    if ($x) { Set-SnapLabel $x.Screen $x.Layout } elseif (-not $ui.SnapScreen.SelectedItem -and $ui.SnapScreen.Items.Count) { Set-SnapLabel ([string]$ui.SnapScreen.Items[0]) '' }
}
function Import-SnapTab {
    Show-SnapNeed
    Import-Snapshots
    if (-not $script:snapLoaded) { $script:snapLoaded = $true; if (-not $script:snapId) { Set-SnapToNeed } }
}
$ui.Tabs.add_SelectionChanged({ param($sender, $e) if ($e.OriginalSource -eq $ui.Tabs -and $ui.Tabs.SelectedItem -eq $ui.SnapTab) { Import-SnapTab } })
$ui.SnapList.add_SelectionChanged({ if (-not $script:snapLoading) { $ui.SnapSaved.Text = ''; Show-Snapshot $(if ($ui.SnapList.SelectedItem) { $ui.SnapList.SelectedItem.Data } else { '' }) } })
$ui.SnapUseNeed.add_Click({ Show-SnapNeed; Set-SnapToNeed })
$ui.SnapFit.add_Click({ if ($script:snapSrc) { Set-ZoomFit $script:zoomViews['snap'] $script:snapSrc.Width $script:snapSrc.Height; $ui.SnapCanvas.Width = $ui.SnapPicture.Width; $ui.SnapCanvas.Height = $ui.SnapPicture.Height; Update-SnapBoxes } })
$ui.SnapFields.add_SelectionChanged({ param($sender, $e) if ($e.OriginalSource -eq $ui.SnapFields -and $script:snapSrc) { Update-SnapPicture } })
function Save-SnapCurrent([switch]$Done) {
    if (-not $script:snapId) { return $false }
    $fields = @($ui.SnapFields.ItemsSource | ForEach-Object { [pscustomobject]@{ Kind = $_.Kind; Name = ([string]$_.Name).Trim(); Says = ([string]$_.Says).Trim(); Read = $_.Read; Origin = $_.Origin; Carried = $_.Carried; Placed = $_.Placed; LayoutName = $_.LayoutName; LayoutSays = $_.LayoutSays; X = $_.X; Y = $_.Y; W = $_.W; H = $_.H } })
    $disp = Get-SnapPicks $ui.SnapDisplay
    Set-PantheonSnapshotLabel -Root $root -Id $script:snapId -Screen ([string]$ui.SnapScreen.SelectedItem) -Layout ([string]$ui.SnapLayout.SelectedItem) -Chosen (Get-SnapPicks $ui.SnapChosen) -Display $disp
    Set-PantheonSnapshotDisplay -Root $root -Display $disp
    if ($Done) { Set-PantheonSnapshotFields -Root $root -Id $script:snapId -Fields $fields -Done } else { Set-PantheonSnapshotFields -Root $root -Id $script:snapId -Fields $fields }
    return $true
}
$ui.SnapSave.add_Click({
    if (-not (Save-SnapCurrent)) { return }
    Import-Snapshots; Show-SnapNeed
    $ui.SnapSaved.Foreground = $green; $ui.SnapSaved.Text = 'Saved. Not counted as done yet.'
})
$ui.SnapDone.add_Click({
    if (-not $script:snapId) { return }
    $blank = @($ui.SnapFields.ItemsSource | Where-Object { $_.Kind -notin 'Not text', 'Icon or graphic' -and -not ([string]$_.Says).Trim() })
    if ($blank.Count) { $ui.SnapSaved.Foreground = $gold; $ui.SnapSaved.Text = 'Field {0} has no text: say what it says, or mark it Not text or Icon or graphic.' -f $blank[0].Index; $ui.SnapFields.SelectedItem = $blank[0]; $ui.SnapFields.ScrollIntoView($blank[0]); return }
    $id = $script:snapId
    # (A picture on hold, or one the menu reader is still learned from, keeps its full size here; the button that asks
    # first can still drop it.)
    $slim = [bool]$ui.SnapSlim.IsChecked -and (Test-PantheonPictureProven -Kind 'snapshot') -and -not (Test-PantheonPictureHeld -Path (Get-PantheonSnapshot -Root $root -Id $id).Image)
    [void](Save-SnapCurrent -Done)
    $m = Measure-PantheonSnapshot (Get-PantheonSnapshot -Root $root -Id $id)
    $freed = 0L; if ($slim) { try { $freed = Convert-PantheonSnapshotToCheck -Root $root -Id $id } catch { $freed = 0L }; $script:rootBytes = Get-PantheonTrainerSize -Folder $root; Show-Folder }
    Show-SnapNeed; Set-SnapToNeed; Import-Snapshots
    $ui.SnapSaved.Foreground = $green
    $ui.SnapSaved.Text = $(if ($freed -gt 0) { ('Full picture dropped ({0:0.0} MB freed), labels and preview kept. ' -f ($freed / 1MB)) } else { '' }) + $(if ($m.Fields) { 'Saved as done. The reader had {0} of {1} fields right ({2:P0}): {3} wrong, {4} missed, {5} not text.' -f $m.Right, $m.Fields, $m.Confidence, $m.Wrong, $m.Missed, $m.False } else { 'Saved as done (no text fields).' }) + (Get-SnapLayoutText $m) + ' The next picture needed is set above.'
})
$ui.SnapRemoveField.add_Click({
    $r = $ui.SnapFields.SelectedItem; if (-not $r) { return }
    if ($r.Origin -eq 'reader') { $r.Kind = 'Not text'; Set-SnapRows @($ui.SnapFields.ItemsSource); $ui.SnapFields.SelectedItem = $r }
    else { Set-SnapRows @($ui.SnapFields.ItemsSource | Where-Object { $_ -ne $r }) }
    Update-SnapPicture
})
$ui.SnapReadAgain.add_Click({
    if (-not $script:snapId) { return }
    [void](Save-SnapCurrent)
    $script:snapReadId = $script:snapId; $ui.SnapSaved.Foreground = $dim; $ui.SnapSaved.Text = 'Reading the picture...'
    Start-Background 'snapshot read' 'param($r, $id) Update-PantheonSnapshotReading -Root $r -Id $id' @($root, $script:snapId) {
        param($res, $err)
        if ($err) { $ui.SnapSaved.Foreground = $gold; $ui.SnapSaved.Text = 'Reading problem: ' + $err; return }
        if ($script:snapId -eq $script:snapReadId) { Show-Snapshot $script:snapId }
        $ui.SnapSaved.Foreground = $dim; $ui.SnapSaved.Text = 'Read: {0} lines of text found.' -f $(@($res)[0])
    }
})
$ui.SnapSlimNow.add_Click({
    if (-not $script:snapId) { return }
    if ((Show-TrainerQuestion 'Keep only the labels and a small preview of this snapshot, and delete its full picture? It can then not be read again. This cannot be undone.' 'Warning') -ne 'Yes') { return }
    $id = $script:snapId
    try { $freed = Convert-PantheonSnapshotToCheck -Root $root -Id $id } catch { $ui.SnapSaved.Foreground = $gold; $ui.SnapSaved.Text = 'Not done: ' + $_.Exception.Message; return }
    $script:rootBytes = Get-PantheonTrainerSize -Folder $root; Show-Folder
    Show-SnapNeed; Import-Snapshots $id
    $ui.SnapSaved.Foreground = $(if ($freed -gt 0) { $green } else { $gold })
    $ui.SnapSaved.Text = $(if ($freed -gt 0) { 'Full picture dropped ({0:0.0} MB freed). Labels and preview kept.' -f ($freed / 1MB) } else { 'Nothing dropped: the snapshot has to be marked done first.' })
})
$ui.SnapDelete.add_Click({
    if (-not $script:snapId) { return }
    if ((Show-TrainerQuestion 'Delete this snapshot and its fields? This cannot be undone.' 'Warning') -ne 'Yes') { return }
    Remove-PantheonSnapshot -Root $root -Id $script:snapId
    $script:snapId = ''; Import-Snapshots; Show-SnapNeed
    $ui.SnapSaved.Foreground = $dim; $ui.SnapSaved.Text = 'Snapshot deleted.'
})
function Get-SnapPoint($e) {
    # A mouse position on the shown picture, in the snapshot's pixels.
    $p = $e.GetPosition($ui.SnapPicture)
    $aw = [Math]::Max(1.0, $ui.SnapPicture.ActualWidth); $ah = [Math]::Max(1.0, $ui.SnapPicture.ActualHeight)
    return @{ DX = $p.X; DY = $p.Y; X = [int]([Math]::Max(0, [Math]::Min($script:snapSrc.Width - 1, $p.X / $aw * $script:snapSrc.Width))); Y = [int]([Math]::Max(0, [Math]::Min($script:snapSrc.Height - 1, $p.Y / $ah * $script:snapSrc.Height))) }
}
function Read-SnapArea([int]$x, [int]$y, [int]$w, [int]$h) {
    # The text Windows OCR reads in one area of the open snapshot (a first guess for a marked field).
    if (-not $script:snapSrc) { return '' }
    return [string](Read-PantheonSnapshotArea -Bitmap $script:snapSrc -X $x -Y $y -W $w -H $h)
}
function Add-SnapField([int]$x, [int]$y, [int]$w, [int]$h) {
    # A field the player marked: a first guess of its text is read from the area, for the player to correct.
    $r = New-SnapRow 0 ([pscustomobject]@{ Kind = 'Value'; Name = ''; Says = (Read-SnapArea $x $y $w $h); Read = ''; Origin = 'owner'; X = $x; Y = $y; W = $w; H = $h })
    Set-SnapRows (@($ui.SnapFields.ItemsSource) + @($r))
    $ui.SnapFields.SelectedItem = $r; $ui.SnapFields.ScrollIntoView($r)
    $ui.SnapSaved.Foreground = $dim; $ui.SnapSaved.Text = 'Field {0} marked: say what it is and check what it says.' -f $r.Index
    Update-SnapPicture
}
$ui.SnapPicture.add_MouseLeftButtonDown({
    param($sender, $e)
    if (-not $script:snapSrc) { return }
    $script:snapDrag = Get-SnapPoint $e
    [Windows.Controls.Canvas]::SetLeft($ui.SnapBand, $script:snapDrag.DX); [Windows.Controls.Canvas]::SetTop($ui.SnapBand, $script:snapDrag.DY)
    $ui.SnapBand.Width = 0; $ui.SnapBand.Height = 0; $ui.SnapBand.Visibility = 'Visible'
    [void]$ui.SnapPicture.CaptureMouse(); $e.Handled = $true
})
$ui.SnapPicture.add_MouseMove({
    param($sender, $e)
    if (-not $script:snapDrag) { return }
    $p = $e.GetPosition($ui.SnapPicture); $d = $script:snapDrag
    [Windows.Controls.Canvas]::SetLeft($ui.SnapBand, [Math]::Min($p.X, $d.DX)); [Windows.Controls.Canvas]::SetTop($ui.SnapBand, [Math]::Min($p.Y, $d.DY))
    $ui.SnapBand.Width = [Math]::Abs($p.X - $d.DX); $ui.SnapBand.Height = [Math]::Abs($p.Y - $d.DY)
})
$ui.SnapPicture.add_MouseLeftButtonUp({
    param($sender, $e)
    if (-not $script:snapDrag) { return }
    $a = $script:snapDrag; $b = Get-SnapPoint $e; $script:snapDrag = $null
    $ui.SnapPicture.ReleaseMouseCapture(); $ui.SnapBand.Visibility = 'Collapsed'
    $x0 = [Math]::Min($a.X, $b.X); $y0 = [Math]::Min($a.Y, $b.Y); $w = [Math]::Abs($b.X - $a.X) + 1; $h = [Math]::Abs($b.Y - $a.Y) + 1
    $rows = @($ui.SnapFields.ItemsSource)
    if ($w -lt 6 -or $h -lt 6) {
        # A click: pick the field under it (the smallest one).
        $hit = @($rows | Where-Object { $b.X -ge $_.X - 2 -and $b.X -le $_.X + $_.W + 2 -and $b.Y -ge $_.Y - 2 -and $b.Y -le $_.Y + $_.H + 2 } | Sort-Object { $_.W * $_.H })
        if ($hit.Count) { $ui.SnapFields.SelectedItem = $hit[0]; $ui.SnapFields.ScrollIntoView($hit[0]) }
        return
    }
    $picked = $ui.SnapFields.SelectedItem
    if ($ui.SnapRedraw.IsChecked -and $picked) {
        $picked.X = $x0; $picked.Y = $y0; $picked.W = $w; $picked.H = $h
        Set-SnapRowPicture $picked; $picked.Changed()
        $ui.SnapRedraw.IsChecked = $false
        $ui.SnapSaved.Foreground = $dim; $ui.SnapSaved.Text = 'Field {0} redrawn. Save to keep it.' -f $picked.Index
        Update-SnapPicture
    } else { Add-SnapField $x0 $y0 $w $h }
})
function Invoke-SnapCapture([System.Drawing.Bitmap]$Bitmap = $null) {
    # Takes one snapshot with the label shown: of the Warframe window's own picture (never another window), or of
    # the picture given (developer check).
    $screen = [string]$ui.SnapScreen.SelectedItem; $layout = [string]$ui.SnapLayout.SelectedItem
    if (-not $screen -or -not $layout) { $ui.SnapStatus.Foreground = $gold; $ui.SnapStatus.Text = 'Pick a menu and a layout first.'; return }
    if (-not $Bitmap) {
        $wf = [Pantheon.Vision]::WarframeWindow()
        if ($wf -eq [IntPtr]::Zero) { $ui.SnapStatus.Foreground = $gold; $ui.SnapStatus.Text = 'Key seen at {0:HH:mm:ss}, but the Warframe window was not found (closed or minimised): nothing taken.' -f (Get-Date); return }
        $Bitmap = [Pantheon.Vision]::CaptureWindow($wf)
        if (-not $Bitmap) { $ui.SnapStatus.Foreground = $gold; $ui.SnapStatus.Text = 'The Warframe window could not be copied: nothing taken.'; return }
        try { [System.Media.SystemSounds]::Asterisk.Play() } catch { }
    }
    try { $s = Save-PantheonSnapshot -Root $root -Bitmap $Bitmap -Screen $screen -Layout $layout -Chosen (Get-SnapPicks $ui.SnapChosen) -Display (Get-SnapPicks $ui.SnapDisplay) } finally { $Bitmap.Dispose() }
    $ui.SnapStatus.Foreground = $green; $ui.SnapStatus.Text = 'Taken at {0:HH:mm:ss}: {1} / {2}, {3} x {4}. Come back here to check its fields.' -f (Get-Date), $s.Screen, $s.Layout, $s.Width, $s.Height
    $script:rootBytes = Get-PantheonTrainerSize -Folder $root; Show-Folder
    Import-Snapshots $s.Id; Show-SnapNeed
    $script:snapReadId = $s.Id; $ui.SnapSaved.Foreground = $dim; $ui.SnapSaved.Text = 'Reading the picture...'
    Start-Background 'snapshot read' 'param($r, $id) Update-PantheonSnapshotReading -Root $r -Id $id' @($root, $s.Id) {
        param($res, $err)
        if ($err) { $ui.SnapSaved.Foreground = $gold; $ui.SnapSaved.Text = 'Reading problem: ' + $err; return }
        # (The first reading may have filed the picture under the menu it shows: the list is drawn again too.)
        if ($script:snapId -eq $script:snapReadId) { Import-Snapshots $script:snapId; Show-SnapNeed }
        $ui.SnapSaved.Foreground = $dim; $ui.SnapSaved.Text = 'Read: {0} lines of text found. Correct them, and drag on the picture to mark what was missed.' -f $(@($res)[0])
    }
}
$snapTimer = New-Object Windows.Threading.DispatcherTimer; $snapTimer.Interval = [TimeSpan]::FromMilliseconds(40)
$snapTimer.add_Tick({
    try {
        $k = @($script:snapPlan.keys | Where-Object { $_.name -eq [string]$ui.SnapKey.SelectedItem }) | Select-Object -First 1
        if (-not $k) { return }
        # (2026-12-23) The key counts only while the game is in front: a key is seen in every program.
        $down = [Pantheon.Vision]::GameInFront() -and [Pantheon.Vision]::KeyDown([int]$k.code)
        # One picture per press: the key has to come up before the next.
        if ($down -and -not $script:snapKeyWas) { $script:snapKeyWas = $true; Invoke-SnapCapture }
        $script:snapKeyWas = $down
    } catch { $ui.SnapStatus.Foreground = $gold; $ui.SnapStatus.Text = 'Snapshot problem: ' + $_.Exception.Message }
})
$ui.SnapArm.add_Checked({
    $script:snapKeyWas = $true; $snapTimer.Start()
    $ui.SnapArm.Content = 'Watching: press ' + [string]$ui.SnapKey.SelectedItem + ' in Warframe'
    $ui.SnapStatus.Foreground = $dim; $ui.SnapStatus.Text = 'Open the screen in Warframe and press the key. Press this button again to stop watching.'
})
$ui.SnapArm.add_Unchecked({ $snapTimer.Stop(); $ui.SnapArm.Content = 'Watch for the key'; $ui.SnapStatus.Text = '' })
$ui.SnapKey.add_SelectionChanged({ if ($ui.SnapArm.IsChecked) { $script:snapKeyWas = $true; $ui.SnapArm.Content = 'Watching: press ' + [string]$ui.SnapKey.SelectedItem + ' in Warframe' } })
$window.add_Closing({ try { $snapTimer.Stop(); if ($script:snapSrc) { $script:snapSrc.Dispose(); $script:snapSrc = $null } } catch { } })

function Show-AfterRecording([string]$dir, $scRes) {
    # What the recording just made needs (owner: review right after Stop), with the way to each tab.
    $rec = Split-Path $dir -Leaf
    $scr = @(Get-PantheonScreenSamples -Root $root | Where-Object { $_.Rec -eq $rec -and -not $_.Reviewed })
    $runs = @(Get-PantheonScreenRuns -Samples $scr)
    $rv = Get-PantheonGlyphReviews -Root $root; $icons = 0
    $gl = Join-Path $dir 'glyphs.jsonl'
    if (Test-Path -LiteralPath $gl) { foreach ($l in [System.IO.File]::ReadLines($gl)) { if ($l -match '"id":"([^"]+)"' -and -not $rv.ContainsKey($Matches[1])) { $icons++ } } }
    $nums = @(Get-PantheonNumberSamples -Dir $dir | Where-Object { -not $_.Reviewed -and (-not $_.Context -or (Test-PantheonCombatScreen $_.Context)) })
    $t = 'To answer: {0} screen pictures (in {1} runs, one answer per run), {2} icons, {3} damage-number pictures.' -f $scr.Count, $runs.Count, $icons, $nums.Count
    if ($scRes) {
        $t += ' The scenario labelled {0} icons and {1} damage numbers for you' -f $scRes.iconsLabelled, $scRes.numbersLabelled
        if ($scRes.plateReads) { $t += '; the plate''s name was read right {0:P0} and the level {1:P0} of {2} reads' -f ($scRes.nameRight / $scRes.plateReads), ($scRes.levelRight / $scRes.plateReads), $scRes.plateReads }
        $t += '.'
    }
    $ui.AfterText.Text = $t + ' When you are done, copy it to the dataset to free the space.'
    $ui.AfterCard.Visibility = 'Visible'
}
$ui.AfterScreens.add_Click({ $ui.Tabs.SelectedItem = $ui.ScreensTab })
$ui.AfterIcons.add_Click({ $ui.Tabs.SelectedItem = $ui.ReviewTab })
$ui.AfterAudit.add_Click({ $ui.Tabs.SelectedItem = $ui.AuditTab; $hit = @($ui.AuditRec.ItemsSource | Where-Object { $_.Data -eq $script:lastRecording })[0]; if ($hit) { $ui.AuditRec.SelectedItem = $hit } })
$ui.AfterExport.add_Click({
    if (-not $script:lastRecording -or $script:session) { return }
    $r = @(Get-PantheonRecordingStates -Root $root | Where-Object { $_.Dir -eq $script:lastRecording })
    if (-not $r.Count) { return }
    if (Confirm-Free $r) { $ui.AfterText.Text = 'Exporting in the background...'; Invoke-Export $r -Free -Then { $ui.AfterText.Text = $ui.ExportText.Text } }
})
$script:BaselineRecordings = 3   # recordings a kind needs answers from (module: Baseline.MinRecordings)
function Show-Guide {
    # What the next recording should cover (owner: guided recording), from the benchmark's baseline state.
    $run = $script:benchRun; if (-not $run) { try { $run = Get-PantheonReadersLast -Root $root } catch { } }
    if (-not $run) { $ui.GuideText.Text = 'Nothing to suggest yet.'; return }
    $lines = @()
    $w = @($run.Fields | Where-Object { $_.Field -like 'Context watcher*' -and $_.Kind })
    $one = @($w | Where-Object { $_.Why -like 'answered in * recording*' } | ForEach-Object { '{0} ({1} of {2})' -f $_.Kind, $_.Recordings, $script:BaselineRecordings })
    if ($one.Count) { $lines += '- Screens to visit again in this recording (recordings so far): ' + ($one -join ', ') }
    $few = @($w | Where-Object { $_.Why -like '*needs about * more answers*' } | ForEach-Object { '{0} (about {1})' -f $_.Kind, $_.Needed })
    if ($few.Count) { $lines += '- Screens needing more pictures: ' + ($few -join ', ') }
    $ic = @($run.Fields | Where-Object { $_.Field -eq 'Status icons' -and $_.Kind -and $_.Kind -ne 'Not a status' })
    $icOne = @($ic | Where-Object { $_.Tested -and $_.Why -like 'answered in * recording*' } | ForEach-Object { '{0} ({1} of {2})' -f $_.Kind, $_.Recordings, $script:BaselineRecordings })
    if ($icOne.Count) { $lines += '- Statuses to apply in a fight this recording (recordings so far; a scenario with that status labels them for you): ' + ($icOne -join ', ') }
    $icFew = @($ic | Where-Object { $_.Tested -and -not $_.AtBaseline -and -not $_.CannotReach -and $_.Why -notlike 'answered in * recording*' } | ForEach-Object { if ($_.Needed -gt 0) { '{0} (about {1} more)' -f $_.Kind, $_.Needed } else { '{0} (close to the target)' -f $_.Kind } })
    if ($icFew.Count) { $lines += '- Statuses needing more answers: ' + ($icFew -join ', ') }
    $work = @($run.Fields | Where-Object { $_.Kind -and $_.CannotReach } | ForEach-Object { $_.Kind })
    if ($work.Count) { $lines += '- The reader needs work for (more answers will not help): ' + ($work -join ', ') }
    $nf = @($run.Fields | Where-Object { $_.Field -eq 'Damage numbers' })[0]
    if ($nf -and -not $nf.AtBaseline) { $lines += '- Damage numbers: {0} answered; {1} (a scenario with your hit labels matching ones for you)' -f $nf.Tested, $(if ($nf.Needed -gt 0) { 'about {0} more prove {1:P0}' -f $nf.Needed, $nf.Target } elseif ($nf.CannotReach) { 'the reader needs work' } else { 'not proven yet' }) }
    $ui.GuideText.Text = $(if ($lines.Count) { $lines -join "`n" } else { 'Everything measured so far is at baseline.' })
}

$ui.ScStatus.ItemsSource = @('(not set)', 'Impact', 'Puncture', 'Slash', 'Heat', 'Cold', 'Electricity', 'Toxin', 'Blast', 'Radiation', 'Gas', 'Magnetic', 'Viral', 'Corrosive')
$ui.ScStatus.SelectedIndex = 0
function Get-ScenarioFromForm {
    # The scenario typed on the Record tab ($null when empty).
    $hit = ConvertTo-PantheonNumberValue $ui.ScHit.Text
    $cm = 0.0; [void][double]::TryParse(($ui.ScCrit.Text -replace ',', '.'), [Globalization.NumberStyles]::Float, [Globalization.CultureInfo]::InvariantCulture, [ref]$cm)
    $lv = 0; [void][int]::TryParse($ui.ScLevel.Text.Trim(), [ref]$lv)
    $st = [string]$ui.ScStatus.SelectedItem; if ($st -eq '(not set)') { $st = '' }
    $en = $ui.ScEnemy.Text.Trim()
    if (-not $en -and -not $lv -and -not $st -and $hit -le 0) { return $null }
    return [ordered]@{ enemy = $en; level = $lv; status = $st; hit = $(if ($hit -gt 0) { $hit } else { 0 }); critMultiplier = $cm }
}

function Show-CategoryManager([string[]]$Fields, [switch]$NoShow) {
    # A small window: the categories of a field with how many answers use them; rename or merge, delete your own.
    [xml]$x = @'
<Window xmlns="http://schemas.microsoft.com/winfx/2006/xaml/presentation" xmlns:x="http://schemas.microsoft.com/winfx/2006/xaml"
        Title="Pantheon trainer - categories" Width="560" Height="600" Background="#14121F" Foreground="#E8E2D0" FontFamily="Segoe UI" FontSize="13" WindowStartupLocation="CenterOwner">
  <DockPanel Margin="16">
    <StackPanel DockPanel.Dock="Top">
      <ComboBox x:Name="Field" Margin="0,0,0,8"/>
      <TextBlock Foreground="#9C96A8" TextWrapping="Wrap" Text="Pick a category. Rename or merge: type the new name (or an existing one to merge into) and press the button; every answer with it follows. Delete: only your own categories that no answer uses." Margin="0,0,0,8"/>
    </StackPanel>
    <StackPanel DockPanel.Dock="Bottom" Margin="0,8,0,0">
      <DockPanel><TextBlock Foreground="#9C96A8" Text="New name or merge into:" VerticalAlignment="Center" Margin="0,0,8,0"/><TextBox x:Name="NewName" Background="#24203A" Foreground="#E8E2D0" BorderBrush="#3A3456" Padding="3,1"/></DockPanel>
      <WrapPanel Margin="0,8,0,0">
        <Button x:Name="DoRename" Content="Rename or merge" Padding="12,5" Margin="0,0,8,0"/>
        <Button x:Name="DoDelete" Content="Delete (yours, unused)" Padding="12,5" Margin="0,0,8,0"/>
        <Button x:Name="DoClose" Content="Close" Padding="12,5"/>
      </WrapPanel>
      <TextBlock x:Name="Msg" Foreground="#7FC97F" TextWrapping="Wrap" Margin="0,8,0,0"/>
    </StackPanel>
    <ListBox x:Name="List" Background="#1C1930" Foreground="#E8E2D0" BorderBrush="#3A3456" DisplayMemberPath="Text"/>
  </DockPanel>
</Window>
'@
    $rootDir = $root   # closures below cannot see the script's own variables
    $dw = [Windows.Markup.XamlReader]::Load((New-Object System.Xml.XmlNodeReader $x)); if ($window.IsLoaded) { $dw.Owner = $window }
    $c = @{}; foreach ($n in 'Field', 'NewName', 'DoRename', 'DoDelete', 'DoClose', 'Msg', 'List') { $c[$n] = $dw.FindName($n) }
    $names = @{ icons = 'Status icons'; screens = 'Screens'; numberAreas = 'OCR audit, numbers: Is it'; numberKinds = 'OCR audit, numbers: Kind'; textAreas = 'OCR audit, text: Is it'; textKinds = 'OCR audit, text: Kind'; textRoles = 'OCR audit: UI text role' }
    $c.Field.ItemsSource = @($Fields | ForEach-Object { $names[$_] }); $c.Field.SelectedIndex = 0
    $fill = {
        $f = $Fields[$c.Field.SelectedIndex]; $use = Get-PantheonCategoryUse -Root $rootDir -Field $f; $own = @(Get-PantheonOwnCategories $rootDir $f)
        $c.List.ItemsSource = @((Get-PantheonFieldChoices -Root $rootDir -Field $f) | ForEach-Object { [pscustomobject]@{ Name = $_; Text = ('{0}   -   {1} answers{2}' -f $_, [int](Get-PantheonValue $use $_ 0), $(if ($own -contains $_) { ', yours' } else { '' })) } })
    }.GetNewClosure()
    $c.Field.add_SelectionChanged($fill)
    $c.List.add_SelectionChanged({ if ($c.List.SelectedItem) { $c.NewName.Text = $c.List.SelectedItem.Name } }.GetNewClosure())
    $c.DoRename.add_Click({
        try {
            $f = $Fields[$c.Field.SelectedIndex]; $from = $c.List.SelectedItem.Name
            if (-not $from) { $c.Msg.Text = 'Pick a category first.'; return }
            $n = Rename-PantheonCategory -Root $rootDir -Field $f -From $from -To $c.NewName.Text
            $c.Msg.Text = '"{0}" -> "{1}": {2} answers changed.' -f $from, $c.NewName.Text.Trim(), $n; & $fill
        } catch { $c.Msg.Text = $_.Exception.Message }
    }.GetNewClosure())
    $c.DoDelete.add_Click({
        try { $f = $Fields[$c.Field.SelectedIndex]; $nm = $c.List.SelectedItem.Name; Remove-PantheonCategory -Root $rootDir -Field $f -Name $nm; $c.Msg.Text = 'Deleted "' + $nm + '".'; & $fill }
        catch { $c.Msg.Text = $_.Exception.Message }
    }.GetNewClosure())
    $c.DoClose.add_Click({ $dw.Close() }.GetNewClosure())
    & $fill
    if ($NoShow -or $null -ne $script:smokeAnswers) { $n = $c.List.Items.Count; $dw.Close(); return $n }
    [void]$dw.ShowDialog()
}
$ui.ManageIcons.add_Click({ Show-CategoryManager @('icons'); $script:glyphFilesKey = ''; Import-Glyphs })
$ui.ManageScreens.add_Click({ Show-CategoryManager @('screens'); Import-Screens })
$ui.ManageKinds.add_Click({ Show-CategoryManager @('numberKinds', 'textRoles'); if ($script:auditDir) { Open-AuditRecording $script:auditDir } })


$script:startedAt = 0
$script:rootBytes = Get-PantheonTrainerSize -Folder $root

function Format-Size([long]$b) { if ($b -ge 1GB) { '{0:N2} GB' -f ($b / 1GB) } else { '{0:N0} MB' -f ($b / 1MB) } }
function Show-Folder { $ui.FolderSize.Text = (Format-Size $script:rootBytes) + ' of 5 GB' }
function Show-Counts {
    $s = $script:session
    if (-not $s) { return }
    $secs = [int](([DateTimeOffset]::UtcNow.ToUnixTimeMilliseconds() - $script:startedAt) / 1000)
    $ui.Elapsed.Text = '{0}:{1:D2}' -f [int][Math]::Floor($secs / 60), ($secs % 60)
    $ui.Looked.Text = [string]$s.Looked
    $skipped = $s.Kept.duplicate + $s.Kept.empty
    $ui.Saved.Text = [string]$s.Saved + ', skipped ' + $skipped + $(if ($s.LimitReached) { ' (limit reached: reading only)' } else { '' })
    $ui.BarSeen.Text = [string]$s.BarFrames + ' frames'
    $b = $s.LastBar
    $sh = $s.Shown
    $ui.Enemy.Text = if ($sh -and $sh.Name) { $sh.Name + $(if ($sh.Faction) { ', ' + $sh.Faction } else { '' }) + $(if ($sh.Level) { ', level ' + $sh.Level } else { '' }) } elseif ($b -and $b.Found) { 'name not read yet' } else { '-' }
    $ui.LastBar.Text = if ($b -and $b.Found) { '{0:P0} full ({1})' -f $b.Fill, (($b.Runs | ForEach-Object { $_.Colour } | Select-Object -Unique) -join ', ') } else { 'not seen' }
    $script:rootBytes = $s.RootBytes; Show-Folder
}
function Set-Recording([bool]$on) {
    $ui.StartStop.Content = if ($on) { 'Stop recording' } else { 'Start recording' }
    $ui.StartStop.Background = if ($on) { [Windows.Media.Brushes]::IndianRed } else { $gold }
    $ui.PerSecond.IsEnabled = -not $on; $ui.SaveEvery.IsEnabled = -not $on; $ui.DeleteAll.IsEnabled = -not $on; $ui.TimedRun.IsEnabled = -not $on
}

# ---------- Timed run ----------
$script:timedMinutes = 0; $script:endsAt = 0L
function Show-Best {
    $b = Get-PantheonBestTimedRun -Root $root
    $ui.BestText.Text = if ($b) { 'Best so far: {0} points in {1} min ({2} a minute), recording {3}.' -f $b.score, $b.minutes, $b.perMinute, $b.session } else { 'No timed runs yet.' }
}
function Show-Score([double]$minutes) {
    $sc = Get-PantheonTimedScore -Summary (Get-PantheonTrainerSummary $script:session.Coverage) -Minutes $minutes
    $ui.ScoreText.Text = '{0} points, {1} a minute' -f $sc.Total, $sc.PerMinute
    $ui.ScoreDetail.Text = (@($sc.Items | Where-Object { $_.Count -gt 0 } | ForEach-Object { '{0,4}  {1} ({2})' -f $_.Points, $_.Title, $_.Count }) -join "`n")
    return $sc
}
function Update-Timed {
    # Returns $true when the time is up.
    if (-not $script:session) { return $false }
    $now = [DateTimeOffset]::UtcNow.ToUnixTimeMilliseconds()
    $elapsedMin = [Math]::Max(0.1, ($now - $script:startedAt) / 60000.0)
    if ($script:timedMinutes -gt 0) {
        $left = [Math]::Max(0, [int](($script:endsAt - $now) / 1000))
        $ui.TimerText.Text = '{0}:{1:D2} left of {2} min' -f [int][Math]::Floor($left / 60), ($left % 60), $script:timedMinutes
        [void](Show-Score $elapsedMin)
        return ($now -ge $script:endsAt)
    }
    $ui.TimerText.Text = 'no timer'
    [void](Show-Score $elapsedMin)
    return $false
}

# Recording runs on a background thread (it used to run on the window's own thread, which froze the window while the
# readers worked: up to 0.8 s a look). The recorder steps the session under a lock; the window shows what it did four
# times a second, skipping a refresh while a look is in progress.
$script:rec = $null
function Start-Recorder($session, [double]$per) {
    $ctl = [hashtable]::Synchronized(@{ Stop = $false; Done = $false; Status = 'waiting'; LastBar = $null; Error = ''; Lock = (New-Object object); StepMs = 0 })
    $rs = [runspacefactory]::CreateRunspace(); $rs.Open()
    $rs.SessionStateProxy.SetVariable('session', $session); $rs.SessionStateProxy.SetVariable('ctl', $ctl)
    $rs.SessionStateProxy.SetVariable('per', $per); $rs.SessionStateProxy.SetVariable('modulePath', (Join-Path $PSScriptRoot 'Pantheon.Trainer.psm1'))
    $ps = [powershell]::Create(); $ps.Runspace = $rs
    [void]$ps.AddScript({
        try {
            Import-Module $modulePath
            Import-PantheonVision
            # Smart recording: the capture thread keeps a 2 s buffer and saves bursts on E, Q, Esc and mouse clicks;
            # this loop reads the newest frame at the chosen rate, as before, and logs the burst frames.
            $cap = New-Object Pantheon.SmartCapture
            $cap.FramesDir = Join-Path $session.Dir 'frames'
            $ctl.Capture = $cap
            $cap.Start()
            $interval = [int](1000 / $per); $key = ''
            try {
                while (-not $ctl.Stop) {
                    $t0 = [Environment]::TickCount
                    try {
                        if ($cap.Status -eq 'away') { $ctl.Status = 'away' }
                        else {
                            $tt = 0L; $bmp = $cap.TakeNewest([ref]$tt)
                            [System.Threading.Monitor]::Enter($ctl.Lock)
                            try {
                                foreach ($ev in $cap.DrainEvents()) {
                                    $f = $ev -split '\|'
                                    switch ($f[0]) {
                                        'burst' { $key = $f[2]; $session.Writer.WriteLine((ConvertTo-Json ([ordered]@{ t = [long]$f[1]; burst = $f[2]; buffered = [int]$f[3] }) -Compress)) }
                                        'frame' { $session.Saved++; $session.Writer.WriteLine((ConvertTo-Json ([ordered]@{ t = [long]$f[1]; frame = ('frames\' + $f[1] + '.png'); value = 'burst'; why = ('burst after ' + $key); kept = $f[2] }) -Compress)) }
                                        default { }
                                    }
                                }
                                if ($bmp) { $ctl.LastBar = Step-PantheonTrainer -State $session -Bitmap $bmp -Now $tt; $ctl.Status = $(if ($cap.Status -eq 'burst') { 'burst' } else { 'recording' }); $ctl.Error = '' }
                                $session.Burst = [ordered]@{ bursts = $cap.Bursts; saved = $cap.BurstSaved; duplicates = $cap.BurstDuplicates; overBudget = $cap.BurstOverBudget; captures = $cap.Captures; lastKey = $cap.LastTrigger }
                            } finally { [System.Threading.Monitor]::Exit($ctl.Lock) }
                        }
                    } catch { $ctl.Error = $_.Exception.Message }
                    $ctl.StepMs = [Environment]::TickCount - $t0
                    # Always leave the window a moment to show the latest state.
                    Start-Sleep -Milliseconds ([Math]::Max(40, $interval - $ctl.StepMs))
                }
            } finally { $cap.Stop() }
        } catch { $ctl.Error = $_.Exception.Message }
        finally { $ctl.Done = $true }
    })
    $script:rec = @{ PS = $ps; Handle = $ps.BeginInvoke(); Runspace = $rs; Ctl = $ctl }
}
function Stop-Recorder {
    # Asks the recorder to stop and waits for it (the look in progress finishes first).
    $r = $script:rec
    if (-not $r) { return }
    $r.Ctl.Stop = $true
    $until = [Environment]::TickCount + 10000
    while (-not $r.Ctl.Done -and [Environment]::TickCount -lt $until) { Start-Sleep -Milliseconds 30; $window.Dispatcher.Invoke([action]{ }, [Windows.Threading.DispatcherPriority]::Background) }
    try { [void]$r.PS.EndInvoke($r.Handle) } catch { }
    $r.PS.Dispose(); $r.Runspace.Dispose()
    $script:rec = $null
}

$timer = New-Object Windows.Threading.DispatcherTimer
$timer.Interval = [TimeSpan]::FromMilliseconds(250)
$timer.add_Tick({
    $s = $script:session
    if (-not $s -or -not $script:rec) { return }
    $ctl = $script:rec.Ctl
    $timeUp = $false
    if (-not [System.Threading.Monitor]::TryEnter($ctl.Lock, 0)) { return }   # a look is in progress: next time
    try {
        $timeUp = Update-Timed
        if ($ctl.Error) { $ui.State.Text = 'Problem: ' + $ctl.Error }
        elseif ($ctl.Status -eq 'away') { $ui.State.Text = 'Recording: waiting for Warframe'; $ui.Now.Text = 'No Warframe window (closed or minimised); nothing is read meanwhile.' }
        elseif ($ctl.Status -eq 'notready') { $ui.State.Text = 'Recording: Warframe window not ready' }
        elseif ($ctl.Status -in 'recording', 'burst') {
            $b = if ($s.Contains('Burst')) { $s.Burst } else { $null }
            $ui.State.Text = $(if ($ctl.Status -eq 'burst') { 'Recording Warframe - burst after ' + $b.lastKey } else { 'Recording Warframe (smart: bursts on E, Q, Esc, clicks)' }) +
                $(if ($b -and $b.bursts) { ' - {0} bursts, {1} burst frames kept, {2} duplicates skipped' -f $b.bursts, $b.saved, $b.duplicates } else { '' })
            $ui.CleanTab.IsEnabled = $false
            Update-Tasks
            $ui.Now.Text = Get-NowText $ctl.LastBar
        }
        Show-Counts
    } catch { $ui.State.Text = 'Problem: ' + $_.Exception.Message }
    finally { [System.Threading.Monitor]::Exit($ctl.Lock) }
    if ($timeUp) { Stop-Recording }
})

function Stop-Recording {
    $timer.Stop()
    if ($script:session) { $ui.State.Text = 'Stopping: finishing the last look...'; Stop-Recorder }
    if ($script:session) {
        $ui.State.Text = 'Stopping: finishing saves...'
        if ($script:timedMinutes -gt 0) {
            # The score over the planned length (or the time actually recorded, if stopped early).
            $now = [DateTimeOffset]::UtcNow.ToUnixTimeMilliseconds()
            $early = $now -lt $script:endsAt
            $mins = if ($early) { [Math]::Round([Math]::Max(0.1, ($now - $script:startedAt) / 60000.0), 2) } else { [double]$script:timedMinutes }
            $sc = Show-Score $mins
            $best = Save-PantheonTimedRun -Root $root -Session $script:session.Name -Score $sc -Minutes $mins
            $script:session.Info.timedRun = [ordered]@{ minutes = $mins; planned = $script:timedMinutes; stoppedEarly = $early; score = $sc.Total; perMinute = $sc.PerMinute }
            $ui.TimerText.Text = $(if ($early) { 'Stopped early after {0} min' -f $mins } else { 'Time is up' })
            $ui.ScoreText.Text = 'Final: {0} points, {1} a minute{2}' -f $sc.Total, $sc.PerMinute, $(if ($best -and $sc.PerMinute -gt [double]$best.perMinute) { ' - a new best!' } elseif ($best) { ' (best: {0} a minute)' -f $best.perMinute } else { '' })
            $script:timedMinutes = 0
        }
        Close-PantheonTrainerSession -State $script:session
        $script:lastRecording = $script:session.Dir
        $scRes = $null; try { $scRes = Invoke-PantheonScenario -Root $root -Dir $script:session.Dir } catch { }
        $saved = $script:session.Saved; $dir = $script:session.Dir
        $script:base = Add-PantheonTrainerSummary @($script:base, $script:session.Info.coverage)
        $script:lastSummary = $script:session.Info.coverage
        $script:session = $null
        $script:rootBytes = Get-PantheonTrainerSize -Folder $root; Show-Folder
        $ui.State.Text = 'Stopped. Saved ' + $saved + ' frames in ' + (Split-Path $dir -Leaf)
        try { Show-AfterRecording $dir $scRes } catch { }
    }
    Set-Recording $false
    Show-Best
    $ui.CleanTab.IsEnabled = $true
    Update-Tasks
    $script:glyphsLoaded = $false   # reloaded when the Review icons tab is next opened
    $ui.Now.Text = 'Not recording. Press Start recording, then go to Warframe.'
}

$ui.StartStop.add_Click({
    if ($script:session) { Stop-Recording; return }
    $per = [double]($ui.PerSecond.SelectedItem.Content)
    $sampleText = [string]$ui.SaveEvery.SelectedItem.Content
    $every = if ($sampleText -eq 'never') { 0 } else { [double]($sampleText -replace ' s', '') }
    $script:session = New-PantheonTrainerSession -Folder $root -PerSecond $per -SampleEvery $every
    $scn = Get-ScenarioFromForm
    if ($scn) { $script:session.Info.scenario = $scn }
    $script:startedAt = [DateTimeOffset]::UtcNow.ToUnixTimeMilliseconds()
    Reset-TaskCounts -NewSession
    $tr = [string]$ui.TimedRun.SelectedItem.Content
    $script:timedMinutes = if ($tr -eq 'no timer') { 0 } else { [int]($tr -replace ' min', '') }
    $script:endsAt = $script:startedAt + $script:timedMinutes * 60000L
    $ui.ScoreDetail.Text = ''
    Start-Recorder $script:session $per
    $timer.Start()
    Set-Recording $true
    $ui.State.Text = 'Recording: waiting for Warframe'
    $ui.Now.Text = 'Go to Warframe and follow the task on the left.'
    Show-Counts
})
$ui.ResetTasks.add_Click({ Reset-TaskCounts })
$ui.OpenFolder.add_Click({
    if (-not (Test-Path -LiteralPath $root)) { [void](New-Item -ItemType Directory -Path $root -Force) }
    Open-TrainerPath $root -Folder
})
$ui.DeleteAll.add_Click({
    if (-not (Test-Path -LiteralPath $root)) { return }
    $answer = Show-TrainerQuestion ('Delete every trainer recording in ' + $root + '? This cannot be undone, and the tasks start again from nothing.') 'Warning'
    if ($answer -ne 'Yes') { return }
    Get-ChildItem -LiteralPath $root -Directory | Remove-Item -Recurse -Force
    $script:rootBytes = Get-PantheonTrainerSize -Folder $root; Show-Folder
    $script:base = Import-PantheonTrainerCoverage -Folder $root
    Update-Tasks
    $ui.State.Text = 'All recordings deleted'
})
$window.add_Closing({ if ($script:session) { Stop-Recording } })

# The developer checks run here, with every handler attached and before anything starts (no automatic export,
# no window shown).
if ($SelfTest) {
    Update-Tasks
    Import-Glyphs
    $missing = @($ui.Keys | Where-Object { $null -eq $ui[$_] })
    if ($missing.Count) { 'Self-test failed: missing ' + ($missing -join ', '); exit 1 }
    if ($SmokeTest) {
        # Click through every tab, every filter, Save and continue, a pick, and the main buttons; report what failed.
        $script:smokeActs = 0; $script:smokeFails = @()
        function Invoke-DispatcherQueue {
            # Runs what was queued for later (focus moves after a pick), as the window's message loop would.
            $frame = New-Object Windows.Threading.DispatcherFrame
            [void]$window.Dispatcher.BeginInvoke([Windows.Threading.DispatcherPriority]::ApplicationIdle, [action]({ $frame.Continue = $false }.GetNewClosure()))
            [Windows.Threading.Dispatcher]::PushFrame($frame)
        }
        $script:smokeAnswers = New-Object System.Collections.Queue; $script:smokeTimes = New-Object System.Collections.Generic.List[object]
        function Wait-Smoke([scriptblock]$Done, [int]$Ms = 120000) {
            # Lets the window's timers run (scans) until $Done says so, or $Ms passes.
            $frame = New-Object Windows.Threading.DispatcherFrame; $t0 = [Environment]::TickCount
            $tm = New-Object Windows.Threading.DispatcherTimer; $tm.Interval = [TimeSpan]::FromMilliseconds(50)
            $tm.add_Tick({ if ((& $Done) -or [Environment]::TickCount - $t0 -gt $Ms) { $tm.Stop(); $frame.Continue = $false } }.GetNewClosure())
            $tm.Start(); [Windows.Threading.Dispatcher]::PushFrame($frame)
        }
        # (2026-12-26) The progress lines below were added for ever (13 MB): past 1 MB the file starts afresh.
        $plogOld = New-Object IO.FileInfo (Join-Path ([System.IO.Path]::GetTempPath()) 'pantheon-smoke-progress.log')
        if ($plogOld.Exists -and $plogOld.Length -gt 1MB) { try { $plogOld.Delete() } catch { } }
        function Invoke-SmokeAct([string]$name, [scriptblock]$sb) {
            $before = $Error.Count; $sw = [Diagnostics.Stopwatch]::StartNew()
            # A progress line per step (start, then time and memory), written at once: a slow or growing step shows while it runs.
            $plog = Join-Path ([System.IO.Path]::GetTempPath()) 'pantheon-smoke-progress.log'
            try { [System.IO.File]::AppendAllText($plog, ('{0:HH:mm:ss} start {1}' -f (Get-Date), $name) + [Environment]::NewLine) } catch { }
            try { & $sb; $script:smokeActs++ } catch { $script:smokeFails += ($name + ': ' + $_.Exception.Message) }
            $script:smokeTimes.Add([pscustomobject]@{ Name = $name; Ms = [int]$sw.ElapsedMilliseconds })
            try { [System.IO.File]::AppendAllText($plog, ('{0:HH:mm:ss} done  {1}  {2:N1}s  {3:N0} MB' -f (Get-Date), $name, ($sw.ElapsedMilliseconds / 1000), ([GC]::GetTotalMemory($false) / 1MB)) + [Environment]::NewLine) } catch { }
            if ($Error.Count -gt $before -and $script:smokeFails -notlike ($name + ':*')) { $script:smokeFails += ($name + ': ' + $Error[0].Exception.Message) }
        }
        $click = { param($b) $b.RaiseEvent((New-Object Windows.RoutedEventArgs([Windows.Controls.Primitives.ButtonBase]::ClickEvent))) }
        foreach ($i in 0..7) { Invoke-SmokeAct ('open tab ' + $i) { $ui.Tabs.SelectedIndex = $i } }
        Invoke-SmokeAct 'review icons load' { Import-Glyphs }
        foreach ($f in @($ui.ReviewFilter.ItemsSource)) { Invoke-SmokeAct ('icons filter ' + $f) { $ui.ReviewFilter.SelectedItem = $f; & $click $ui.ReloadGlyphs } }
        Invoke-SmokeAct 'screens load' { Import-Screens }
        foreach ($f in @($ui.ScreenFilter.ItemsSource)) { Invoke-SmokeAct ('screens filter ' + $f) { $ui.ScreenFilter.SelectedItem = $f; & $click $ui.ScreensRefresh } }
        Invoke-SmokeAct 'screens pick' { $ui.ScreenFilter.SelectedItem = 'All'; $row = @($ui.ScreenList.ItemsSource)[0]; if ($row) { $b = New-Object Windows.Controls.Button; $b.Content = $row.Chosen; Show-PickMenu $b 'screens' $row; Complete-Pick 'In a mission' } }
        Invoke-SmokeAct 'icons pick' { $ui.ReviewFilter.SelectedItem = 'All'; $row = @($ui.GlyphList.ItemsSource)[0]; if ($row) { $b = New-Object Windows.Controls.Button; Show-PickMenu $b 'icons' $row; Complete-Pick 'Heat' } }
        foreach ($pf in @(@{ Tab = $ui.ReviewTab; Lb = $ui.GlyphList; Filter = $ui.ReviewFilter; Field = 'icons'; Value = 'Unsure' }, @{ Tab = $ui.ScreensTab; Lb = $ui.ScreenList; Filter = $ui.ScreenFilter; Field = 'screens'; Value = 'Loading' })) {
            Invoke-SmokeAct ('pick shows on its button (' + $pf.Field + ')') {
                $ui.Tabs.SelectedItem = $pf.Tab; $pf.Filter.SelectedItem = 'All'
                $window.Content.Measure((New-Object Windows.Size(940, 2000))); $window.Content.Arrange((New-Object Windows.Rect(0, 0, 940, 2000))); $window.Content.UpdateLayout()
                if ($pf.Lb.Items.Count) {
                    $c0 = $pf.Lb.ItemContainerGenerator.ContainerFromIndex(0); $b0 = if ($c0) { Find-PickButton $c0 } else { $null }
                    if (-not $b0) { throw 'no pick button on the first row' }
                    if ($b0) { Show-PickMenu $b0 $pf.Field $pf.Lb.Items[0]; Complete-Pick $pf.Value; $window.Content.UpdateLayout(); if ([string]$b0.Content -ne $pf.Value) { throw ('the button shows "' + $b0.Content + '" after picking ' + $pf.Value) } }
                }
            }
        }
        Invoke-SmokeAct 'group pick by number (a field with a sub-category)' {
            [void](Add-PantheonCustomCategory -Root $root -Field 'icons' -Name 'Not a status: Jumbled text')
            $ui.Tabs.SelectedItem = $ui.ReviewTab; $ui.ReviewFilter.SelectedItem = 'All'
            $window.Content.Measure((New-Object Windows.Size(940, 2000))); $window.Content.Arrange((New-Object Windows.Rect(0, 0, 940, 2000))); $window.Content.UpdateLayout()
            if ($ui.GlyphList.Items.Count) {
                $ui.GlyphList.SelectedIndex = 0; $c0 = $ui.GlyphList.ItemContainerGenerator.ContainerFromIndex(0); $b0 = if ($c0) { Find-PickButton $c0 } else { $null }
                $groups = Get-PantheonChoiceGroups (Get-PantheonFieldChoices -Root $root -Field 'icons'); $gi = 0; for ($q = 0; $q -lt $groups.Count; $q++) { if ($groups[$q].Head -eq 'Not a status') { $gi = $q + 1 } }
                if (-not $b0) { throw 'no pick button on the first row' }
                Invoke-ListPick $ui.GlyphList 'icons' $ui.GlyphList.Items[0] $b0 $groups[$gi - 1] $gi
                $script:pick.Menu.RaiseEvent((New-Object Windows.RoutedEventArgs([Windows.Controls.ContextMenu]::OpenedEvent)))
                Complete-Pick 'Not a status'
            }
            Invoke-DispatcherQueue
        }
        Invoke-SmokeAct 'export tab' { Show-ExportTab; Show-ExportProof }
        Invoke-SmokeAct 'audit load' { Import-AuditRecordings }
        foreach ($kd in @($ui.AuditKind.ItemsSource)) { Invoke-SmokeAct ('audit pictures ' + $kd) { $ui.AuditKind.SelectedItem = $kd } }
        Invoke-SmokeAct 'audit zoom' { $ui.AuditKind.SelectedItem = 'All pictures'; $ui.AuditFilter.SelectedItem = 'All'; if ($ui.AuditSamples.Items.Count) { $ui.AuditSamples.SelectedIndex = 0; Set-ZoomLevel $script:zoomViews['audit'] 3.0; & $click $ui.AuditFit } }
        Invoke-SmokeAct 'icons reverse review' { $ui.ReviewFilter.SelectedItem = 'Reverse review (answered, least sure first)'; Set-ZoomLevel $script:zoomViews['glyph'] 2.0; Wait-Smoke { Test-BackgroundIdle }; if ($script:glyphDone -and -not $ui.GlyphList.Items.Count) { throw 'reverse review shows nothing after its background work' } }
        Invoke-SmokeAct 'screens reverse review' { $ui.ScreenFilter.SelectedItem = 'Reverse review (answered, least sure first)'; Wait-Smoke { Test-BackgroundIdle } }
        Invoke-SmokeAct 'dps tab' { Import-DpsRecordings }
        Invoke-SmokeAct 'readers: add, read, save as gold, measure' {
            $sb = New-Object System.Drawing.Bitmap(1280, 540); $sg = [System.Drawing.Graphics]::FromImage($sb); $sg.Clear([System.Drawing.Color]::Black)
            $sf = New-Object System.Drawing.Font('Segoe UI', 18, [System.Drawing.FontStyle]::Bold); $sg.DrawString('INVIGORATIONS', $sf, [System.Drawing.Brushes]::White, 40, 20); $sg.DrawString('INVIGORATION FOR EXCALIBUR', $sf, [System.Drawing.Brushes]::White, 100, 150); $sg.DrawString('+200% Ability Strength', $sf, [System.Drawing.Brushes]::White, 100, 210); $sg.DrawString('+1000 Armor', $sf, [System.Drawing.Brushes]::White, 100, 250); $sg.Dispose()
            $sp = Join-Path $root 'smoke-invigoration.png'; $sb.Save($sp); $sb.Dispose()
            [void](Add-PantheonReaderGold -Root $root -Reader 'invigoration' -Path $sp)
            Import-Readers
            if (-not $ui.ReaderShots.Items.Count) { throw 'the added screenshot is not listed' }
            if ($ui.ReaderO1.Items.Count -lt 10 -or $ui.ReaderU1.Items.Count -lt 10) { throw ('the buff lists hold {0} and {1} choices (nested?)' -f $ui.ReaderO1.Items.Count, $ui.ReaderU1.Items.Count) }
            $ui.ReaderShots.SelectedIndex = 0; & $click $ui.ReaderSave; & $click $ui.ReaderMeasure; Wait-Smoke { Test-BackgroundIdle }
            # (The buttons are what is checked here; the scratch copy has no warframe list, so there may be nothing to measure.)
            if ($ui.ReaderScore.Text -like 'Not available*' -or $ui.ReaderScore.Text -like 'Measuring*') { throw ('measurement failed: ' + $ui.ReaderScore.Text) }
        }
        Invoke-SmokeAct 'readers: H4 relic rewards and H5 riven, add, read, save as gold, measure' {
            # (The scratch copy has no game data: the readings say so; the buttons and the text answers are what is checked.)
            foreach ($rk in @(@('H4 Relic rewards', 'relic', ('Forma Blueprint' + [Environment]::NewLine + 'Akstiletto Prime Barrel')), @('H5 Riven', 'riven', ('Braton Prime' + [Environment]::NewLine + 'Critical Chance | 120.5' + [Environment]::NewLine + 'Zoom | -34.2')))) {
                $ui.ReaderPick.SelectedItem = $rk[0]; Invoke-DispatcherQueue
                if ($ui.ReaderAnswer.Visibility -ne 'Visible' -or $ui.ReaderOffers.Visibility -ne 'Collapsed') { throw ($rk[0] + ': the text answer is not the one shown') }
                $sb = New-Object System.Drawing.Bitmap(960, 540); $sg = [System.Drawing.Graphics]::FromImage($sb); $sg.Clear([System.Drawing.Color]::Black)
                $sf = New-Object System.Drawing.Font('Segoe UI', 16, [System.Drawing.FontStyle]::Bold); $sg.DrawString('FORMA BLUEPRINT', $sf, [System.Drawing.Brushes]::White, 100, 300); $sg.Dispose()
                $sp = Join-Path $root ('smoke-' + $rk[1] + '.png'); $sb.Save($sp); $sb.Dispose()
                [void](Add-PantheonReaderGold -Root $root -Reader $rk[1] -Path $sp)
                Import-Readers
                if (-not $ui.ReaderShots.Items.Count) { throw ($rk[0] + ': the added screenshot is not listed') }
                $ui.ReaderShots.SelectedIndex = 0; Invoke-DispatcherQueue
                $ui.ReaderAnswer.Text = $rk[2]; & $click $ui.ReaderSave
                $saved = @((Get-PantheonReaderLabels -Root $root -Reader $rk[1]).Values | Where-Object { $_.labelled })
                if (-not $saved.Count) { throw ($rk[0] + ': the answer was not saved: ' + $ui.ReaderSaved.Text) }
                if ($rk[1] -eq 'riven' -and ([string]$saved[0].weapon -ne 'Braton Prime' -or @($saved[0].stats).Count -ne 2 -or [double]@($saved[0].stats)[1].number -ne -34.2)) { throw 'H5: the saved answer is not the text given' }
                & $click $ui.ReaderMeasure; Wait-Smoke { Test-BackgroundIdle }
                if ($ui.ReaderScore.Text -like 'Not available*' -or $ui.ReaderScore.Text -like 'Measuring*') { throw ($rk[0] + ': measurement failed: ' + $ui.ReaderScore.Text) }
            }
            $ui.ReaderPick.SelectedIndex = 0; Invoke-DispatcherQueue
        }
        Invoke-SmokeAct 'ocr measurements' { Show-OcrQuality; Wait-Smoke { Test-BackgroundIdle }; if ($ui.AuditQuality.Text -like 'Not available*' -or $ui.AuditQuality.Text -like 'Measuring*') { throw $ui.AuditQuality.Text } }
        Invoke-SmokeAct 'background: benchmark and scores done' { Wait-Smoke { Test-BackgroundIdle } 300000; if (-not (Test-BackgroundIdle)) { throw 'background work still running after 5 minutes' } }
        Invoke-SmokeAct 'audit answers (one list, several boxes)' {
            $ui.AuditKind.SelectedItem = 'All pictures'; $ui.AuditFilter.SelectedItem = 'All'
            if ($ui.AuditSamples.Items.Count) {
                $ui.AuditSamples.SelectedIndex = 0
                $rs = @($ui.AuditItems.ItemsSource)
                if ($rs.Count -ge 2) { $ui.AuditItems.SelectedItems.Clear(); [void]$ui.AuditItems.SelectedItems.Add($rs[0]); [void]$ui.AuditItems.SelectedItems.Add($rs[1]); Set-RowAnswer 'boxWhat' $rs[0] 'UI text'; Set-RowAnswer 'textRoles' $rs[0] 'Stat value'; if ($rs[1].Area -ne 'UI text' -or $rs[1].Kind -ne 'Stat value') { throw ('an answer on a selected row did not reach the other selected row (selected {0}; row 2: {1} / {2}; picture {3})' -f $ui.AuditItems.SelectedItems.Count, $rs[1].Area, $rs[1].Kind, $script:auditSample.Id) } }
                & $click $ui.AuditSave
            }
        }
        Invoke-SmokeAct 'audit drop and restore' {
            $ui.AuditFilter.SelectedItem = 'All'
            if ($ui.AuditSamples.Items.Count) { $x = $ui.AuditSamples.Items[0].Data; Set-PantheonDroppedSample -Root $root -Id $x.Id -Reason 'Duplicate'; $x.Dropped = $true; $ui.AuditFilter.SelectedItem = 'Dropped pictures'; if (-not $ui.AuditSamples.Items.Count) { throw 'a dropped picture is not under Dropped pictures' }; Set-PantheonDroppedSample -Root $root -Id $x.Id -Restore; $x.Dropped = $false }
        }
        foreach ($f in @($ui.AuditFilter.ItemsSource)) { Invoke-SmokeAct ('audit filter ' + $f) { $ui.AuditFilter.SelectedItem = $f } }
        Invoke-SmokeAct 'audit save' { $ui.AuditFilter.SelectedItem = 'All'; if ($ui.AuditSamples.Items.Count) { $ui.AuditSamples.SelectedIndex = 0; & $click $ui.AuditSave } }
        Invoke-SmokeAct 'reset counts' { Reset-TaskCounts }
        # Every other button (2026-11-22 audit): questions answered Yes by the test, launches only noted.
        Invoke-SmokeAct 'record: reset button' { & $click $ui.ResetTasks }
        foreach ($cb in $ui.PerSecond, $ui.SaveEvery, $ui.TimedRun) { Invoke-SmokeAct ('record: ' + $cb.Name + ' choices') { foreach ($v in @($cb.Items)) { $cb.SelectedItem = $v } ; $cb.SelectedIndex = 0 } }
        Invoke-SmokeAct 'record: open folder (noted, not opened)' { & $click $ui.OpenFolder; if (-not $script:smokeOpened.Count) { throw 'nothing would have opened' } }
        foreach ($b in $ui.AfterScreens, $ui.AfterIcons, $ui.AfterAudit, $ui.AfterExport) { Invoke-SmokeAct ('after recording: ' + $b.Name) { $script:lastRecording = $script:auditDir; & $click $b; Wait-Smoke { -not $script:exportProg } } }
        Invoke-SmokeAct 'icons: accept all shown guesses' { $ui.Tabs.SelectedItem = $ui.ReviewTab; $ui.ReviewFilter.SelectedItem = 'Not reviewed'; & $click $ui.ConfirmShown }
        Invoke-SmokeAct 'icons: select rows (zoom view)' { $ui.ReviewFilter.SelectedItem = 'All'; for ($i = 0; $i -lt [Math]::Min(25, $ui.GlyphList.Items.Count); $i++) { $ui.GlyphList.SelectedIndex = $i }; & $click $ui.GlyphFit }
        Invoke-SmokeAct 'screens: accept all shown guesses' { $ui.Tabs.SelectedItem = $ui.ScreensTab; $ui.ScreenFilter.SelectedItem = 'Not labelled'; & $click $ui.ScreensRight }
        foreach ($b in $ui.ManageIcons, $ui.ManageScreens, $ui.ManageKinds) { Invoke-SmokeAct ('manage categories: ' + $b.Name) { & $click $b } }
        Invoke-SmokeAct 'ocr audit: walk 40 pictures' { $ui.Tabs.SelectedItem = $ui.AuditTab; $ui.AuditKind.SelectedItem = 'All pictures'; $ui.AuditFilter.SelectedItem = 'All'; for ($i = 0; $i -lt [Math]::Min(40, $ui.AuditSamples.Items.Count); $i++) { $ui.AuditSamples.SelectedIndex = $i } }
        Invoke-SmokeAct 'ocr audit: every recording' { foreach ($r in @($ui.AuditRec.ItemsSource)) { $ui.AuditRec.SelectedItem = $r } }
        Invoke-SmokeAct 'ocr audit: box buttons' {
            $ui.AuditFilter.SelectedItem = 'All'
            if ($ui.AuditSamples.Items.Count) {
                $ui.AuditSamples.SelectedIndex = 0
                if ($ui.AuditItems.Items.Count) { $ui.AuditItems.SelectedIndex = 0; & $click $ui.AuditRemove }
                & $click $ui.AuditReset; & $click $ui.AuditFit; & $click $ui.AuditOpenFrame; & $click $ui.AuditRescore
                $ui.AuditRedraw.IsChecked = $true; $ui.AuditRedraw.IsChecked = $false
                & $click $ui.AuditDrop; Invoke-DispatcherQueue
                if ($ui.AuditSamples.Items.Count -gt 1) { $ui.AuditSamples.SelectedIndex = 1; & $click $ui.AuditNoDamage }
            }
        }
        Invoke-SmokeAct 'ocr audit: changes saved when moving to another picture' {
            $ui.AuditKind.SelectedItem = 'All pictures'; $ui.AuditFilter.SelectedItem = 'All'
            if ($ui.AuditSamples.Items.Count -ge 2) {
                $ui.AuditSamples.SelectedIndex = 0
                $r0 = @($ui.AuditItems.ItemsSource)[0]
                if ($r0) {
                    $id = $r0.Id; $r0.Area = 'Noise (not text)'; $r0.Kind = ''; $r0.ValueText = ''
                    $ui.AuditSamples.SelectedIndex = 1
                    $saved = (Get-PantheonNumberReviews -Root $root)[$id]; if (-not $saved) { $saved = (Get-PantheonTextReviews -Root $root)[$id] }
                    if (-not $saved -or ((ConvertTo-PantheonBoxAnswer -Review $saved -Type $(if ($id -like '*/x*') { 'text' } else { 'numbers' })).What -ne 'Noise (not text)')) { throw 'a change was lost when moving to the next picture' }
                }
            }
        }
        Invoke-SmokeAct 'ocr audit: screen pick' { if ($script:auditSample) { & $click $ui.AuditScreen; Complete-Pick 'Arsenal' } }
        Invoke-SmokeAct 'ocr audit: scan for numbers (to the end)' { if ($script:auditDir) { & $click $ui.AuditFind; Wait-Smoke { -not $auditTimer.IsEnabled } } }
        Invoke-SmokeAct 'ocr audit: scan for text (to the end)' { if ($script:auditDir) { & $click $ui.AuditScanText; Wait-Smoke { -not $textTimer.IsEnabled } } }
        Invoke-SmokeAct 'readers: add screenshots, from recordings, not this screen, remove' {
            $ui.Tabs.SelectedItem = $ui.ReadersTab
            $sb2 = New-Object System.Drawing.Bitmap(320, 180); $sp2 = Join-Path $root 'smoke-file.png'; $sb2.Save($sp2); $sb2.Dispose(); $script:smokeFiles = @($sp2)
            & $click $ui.ReaderAddFiles; & $click $ui.ReaderAddRec
            if ($ui.ReaderShots.Items.Count) { $ui.ReaderShots.SelectedIndex = $ui.ReaderShots.Items.Count - 1; & $click $ui.ReaderNotScreen; & $click $ui.ReaderFit; $ui.ReaderShots.SelectedIndex = $ui.ReaderShots.Items.Count - 1; & $click $ui.ReaderRemove }
        }
        Invoke-SmokeAct 'snapshots: take (stand-in picture), read, correct, mark a field, done, delete' {
            $ui.Tabs.SelectedItem = $ui.SnapTab
            if (-not $ui.SnapNeed.Text -or -not $ui.SnapLayout.SelectedItem) { throw 'no picture is asked for on a fresh folder' }
            if ($ui.SnapDisplay.Children.Count -lt 11) { throw 'the display settings are not shown' }
            $sb = New-Object System.Drawing.Bitmap(1280, 540); $sg = [System.Drawing.Graphics]::FromImage($sb); $sg.Clear([System.Drawing.Color]::FromArgb(20, 24, 40))
            $sf = New-Object System.Drawing.Font('Segoe UI', 20, [System.Drawing.FontStyle]::Bold); $sg.DrawString('INVIGORATIONS', $sf, [System.Drawing.Brushes]::White, 40, 20); $sg.DrawString('30% Required', $sf, [System.Drawing.Brushes]::Orange, 320, 350); $sg.Dispose(); $sf.Dispose()
            $want = '{0} / {1}' -f $ui.SnapScreen.SelectedItem, $ui.SnapLayout.SelectedItem
            Invoke-SnapCapture $sb; Wait-Smoke { Test-BackgroundIdle }
            if ($ui.SnapList.Items.Count -ne 1 -or -not $script:snapId) { throw 'the snapshot is not listed and open' }
            if ($ui.SnapList.Items[0].Label -notlike ('*' + $want + '*')) { throw 'the snapshot is not labelled with the picture asked for' }
            $read = @($ui.SnapFields.ItemsSource).Count
            Add-SnapField 100 400 220 40
            if (@($ui.SnapFields.ItemsSource).Count -ne $read + 1) { throw 'a marked field is not added' }
            $mv = @($ui.SnapFields.ItemsSource)[-1]
            Set-SnapFieldBox $mv 90 396 220 40; Step-SnapField $mv 'W+'; Step-SnapField $mv 'W+'; Step-SnapField $mv 'H-'
            if ($mv.X -ne 90 -or $mv.Y -ne 396 -or $mv.W -ne 222 -or $mv.H -ne 39) { throw ('moving and resizing a field gave {0},{1} {2}x{3}' -f $mv.X, $mv.Y, $mv.W, $mv.H) }
            Set-SnapFieldBox $mv 5000 -50 222 39
            if ($mv.X -ne 1280 - 222 -or $mv.Y -ne 0) { throw 'a moved field left the picture' }
            if (-not $mv.Picture -or $mv.BoxW -le 0) { throw 'a moved field has no cut-out' }
            if ($ui.SnapCanvas.Children.Count -ne 1 + 2 * @($ui.SnapFields.ItemsSource).Count) { throw 'the boxes over the picture do not match the fields' }
            Set-SnapFieldBox $mv 100 400 220 40
            $ui.SnapFields.SelectedIndex = 0; Set-ZoomLevel $script:zoomViews['snap'] 2.0; & $click $ui.SnapFit
            @($ui.SnapFields.ItemsSource)[-1].Says = 'Stand-in value'
            & $click $ui.SnapSave; if ($ui.SnapSaved.Text -notlike 'Saved*') { throw 'Save for later did not save' }
            & $click $ui.SnapReadAgain; Wait-Smoke { Test-BackgroundIdle }
            if (@($ui.SnapFields.ItemsSource | Where-Object { $_.Origin -eq 'owner' }).Count -ne 1) { throw 'reading again lost the marked field' }
            $ui.SnapFields.SelectedIndex = @($ui.SnapFields.ItemsSource).Count - 1; & $click $ui.SnapRemoveField
            Add-SnapField 100 400 220 40; @($ui.SnapFields.ItemsSource)[-1].Says = 'Stand-in value'
            & $click $ui.SnapDone
            if ($ui.SnapSaved.Text -notlike 'Saved as done*') { throw ('done did not save: ' + $ui.SnapSaved.Text) }
            if ($script:snapNeeds.Audited -ne 1) { throw 'the done snapshot is not counted' }
            if ($script:snapId) { throw 'the label did not move on to the next picture' }
            & $click $ui.SnapUseNeed
            $ui.SnapList.SelectedIndex = 0; & $click $ui.SnapDelete
            if ($ui.SnapList.Items.Count) { throw 'the snapshot was not deleted' }
            # (Watch for the key is not pressed: it would look at the real keyboard and the Warframe window.)
        }
        Invoke-SmokeAct 'dps: every recording' { $ui.Tabs.SelectedItem = $ui.DpsTab; foreach ($r in @($ui.DpsRec.ItemsSource)) { $ui.DpsRec.SelectedItem = $r } }
        Invoke-SmokeAct 'export: copy one, copy and delete, all' { $ui.Tabs.SelectedItem = $ui.CleanTab; Show-ExportTab; if ($ui.ExportList.Items.Count) { $ui.ExportList.SelectedIndex = 0; & $click $ui.ExportOne; Wait-Smoke { -not $script:exportProg }; & $click $ui.ExportFree; Wait-Smoke { -not $script:exportProg }; & $click $ui.ExportAllFree; Wait-Smoke { -not $script:exportProg } } }
        Invoke-SmokeAct 'startup: expiry in the background' { Invoke-Expiry; Wait-Smoke { Test-BackgroundIdle } }
        Invoke-SmokeAct 'guide' { Show-Guide }
        foreach ($fs in @(@('icons'), @('screens'), @('numberKinds', 'textRoles'))) { Invoke-SmokeAct ('categories ' + $fs[0]) { if (-not (Show-CategoryManager $fs -NoShow)) { throw 'empty category list' } } }
        Invoke-SmokeAct 'after recording' { $d0 = @(Get-ChildItem -LiteralPath $root -Directory | Where-Object { $_.Name -match '^\d{8}-\d{6}$' })[0]; if ($d0) { Show-AfterRecording $d0.FullName ([pscustomobject]@{ iconsLabelled = 1; numbersLabelled = 2; plateReads = 4; nameRight = 3; levelRight = 2 }) } }
        Invoke-DispatcherQueue
        Invoke-SmokeAct 'background: all done' { Wait-Smoke { Test-BackgroundIdle } 300000; if (-not (Test-BackgroundIdle)) { throw 'background work still running after 5 minutes' } }
        # Last, on the copy: delete everything (the button asks; the test answers Yes).
        Invoke-SmokeAct 'record: delete all recordings (copy only)' { if ($root -eq $script:smokeRoot) { $ui.Tabs.SelectedIndex = 0; & $click $ui.DeleteAll } }
        if ($script:smokeFails.Count) { 'Smoke test FAILED: ' + ($script:smokeFails -join ' | ') } else { 'Smoke test ok: {0} actions' -f $script:smokeActs }
        'Slowest: ' + ((@($script:smokeTimes | Sort-Object Ms -Descending | Select-Object -First 15) | ForEach-Object { '{0} {1:N1}s' -f $_.Name, ($_.Ms / 1000) }) -join '; ')
        if ($script:smokeRoot -and $script:smokeRoot -ne $root -or ($script:smokeRoot -and $script:smokeRoot -like '*pantheon-smoke-*')) { if ($script:smokeRoot.StartsWith([System.IO.Path]::GetTempPath())) { Remove-Item -LiteralPath $script:smokeRoot -Recurse -Force -ErrorAction SilentlyContinue } }
    }
    'Self-test ok: window built with {0} controls, {1} tasks, current: {2}; {3} icons to review; export tab ready' -f $ui.Count, $ui.TaskList.Children.Count, $ui.TaskTitle.Text, $script:glyphs.Count
    if ($RenderTo) {
        # Draw the window to a PNG without showing it (layout check).
        $ui.TimerText.Text = '3:12 left of 5 min'; $ui.ScoreText.Text = '187 points, 104.0 a minute'; $ui.ScoreDetail.Text = '  50  Enemies seen to the very end (5)'; $ui.Now.Text = 'Lancer (Grineer), level 100 in view: armour bar, 42% left. Statuses: Puncture 1, Slash 2, Heat 4, Radiation 2, Viral 4. Green part (damage the DoTs will still do): 7% of the bar, health now 49%, about 2,039 HP, from Slash and Heat. Counts toward this task.'
        $ui.Tabs.SelectedIndex = $RenderTab
        if ($RenderTab -eq 2) { Import-Screens }
        if ($RenderTab -eq 3) { Show-ExportTab; Show-ExportProof }
        if ($RenderTab -eq 4) { $ui.AuditFilter.SelectedItem = 'All'; Import-AuditRecordings }
        if ($RenderTab -eq 5) { Import-Readers }
        if ($RenderTab -eq 6) { Import-DpsRecordings }
        if ($RenderTab -eq 7) { Import-SnapTab; if ($ui.SnapList.Items.Count) { $ui.SnapList.SelectedIndex = 0 } }
        if ($RenderTab -eq 1) { Import-Glyphs }
        $ui.Tabs.UpdateLayout()
        # Tabs with a stretching list are drawn at a fixed height; the others at their full height.
        $rw = if ($RenderTab -in 4, 5, 7) { 1240.0 } else { 940.0 }
        $rh = if ($RenderTab -in 0, 3) { [double]::PositiveInfinity } else { 1100.0 }
        $window.Measure((New-Object Windows.Size($rw, $rh)))
        $content = $window.Content
        $content.Measure((New-Object Windows.Size($rw, $rh)))
        $content.Arrange((New-Object Windows.Rect(0, 0, $rw, $content.DesiredSize.Height)))
        $rtb = New-Object Windows.Media.Imaging.RenderTargetBitmap($rw, [int]$content.DesiredSize.Height, 96, 96, [Windows.Media.PixelFormats]::Pbgra32)
        $dv = New-Object Windows.Media.DrawingVisual; $dc = $dv.RenderOpen()
        $dc.DrawRectangle($window.Background, $null, (New-Object Windows.Rect(0, 0, $rw, $content.DesiredSize.Height))); $dc.Close()
        $rtb.Render($dv); $rtb.Render($content)
        $enc = New-Object Windows.Media.Imaging.PngBitmapEncoder; $enc.Frames.Add([Windows.Media.Imaging.BitmapFrame]::Create($rtb))
        $fs = [System.IO.File]::Create($RenderTo); $enc.Save($fs); $fs.Dispose()
        'Rendered to ' + $RenderTo
    }
    exit 0
}

Invoke-Expiry
Show-Folder
Set-Recording $false
Show-Best
Reset-TaskCounts -NewSession
$window.add_ContentRendered({ $window.Dispatcher.BeginInvoke([action]{ try { Show-Guide } catch { $ui.GuideText.Text = '' } }, [Windows.Threading.DispatcherPriority]::Background) | Out-Null })
# The review tabs load when first opened (the benchmark and pictures are not needed to record).
$ui.Now.Text = 'Not recording. Press Start recording, then go to Warframe.'
[void]$window.ShowDialog()
