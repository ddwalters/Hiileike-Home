using System.Security.Claims;
using System.Text.Json;
using HiileikeHome.Planner;

namespace HiileikeHome.Analytics;

internal sealed class AnalyticsSnapshots(IConfiguration configuration, bool isDevelopment)
{
    internal const string AccessPolicy = "ServerAnalyticsAccess";
    private const int MaxSnapshotBytes = 1024 * 1024;

    private readonly string directory = configuration["Analytics:Directory"] ?? "/lore-data/.analytics";

    internal bool IsLocalPreview { get; } = isDevelopment && !configuration.GetSection("Analytics").Exists();

    internal bool CanView(ClaimsPrincipal user) => IsLocalPreview || IsOwner(user);

    private bool IsOwner(ClaimsPrincipal user)
    {
        var userKey = PlannerStore.TryGetOwnerKey(user);
        if (userKey is null)
            return false;

        try
        {
            var ownerKey = configuration["Analytics:OwnerKey"] ?? File.ReadAllText(Path.Combine(directory, "owner-key"));
            return string.Equals(userKey, ownerKey.Trim(), StringComparison.Ordinal);
        }
        catch (IOException)
        {
            return false;
        }
        catch (UnauthorizedAccessException)
        {
            return false;
        }
    }

    internal async Task<object> ReadAsync(CancellationToken cancellationToken)
    {
        var health = ReadSnapshotAsync("health.json", cancellationToken);
        var storage = ReadSnapshotAsync("storage.json", cancellationToken);
        var maintenance = ReadSnapshotAsync("maintenance.json", cancellationToken);
        await Task.WhenAll(health, storage, maintenance);

        return new { health = await health, storage = await storage, maintenance = await maintenance };
    }

    private async Task<JsonElement?> ReadSnapshotAsync(string filename, CancellationToken cancellationToken)
    {
        try
        {
            await using var stream = new FileStream(Path.Combine(directory, filename), FileMode.Open, FileAccess.Read, FileShare.Read | FileShare.Delete, 4096, useAsync: true);
            if (stream.Length > MaxSnapshotBytes)
                return null;

            using var document = await JsonDocument.ParseAsync(stream, cancellationToken: cancellationToken);
            return document.RootElement.ValueKind == JsonValueKind.Object ? document.RootElement.Clone() : null;
        }
        catch (IOException)
        {
            return null;
        }
        catch (UnauthorizedAccessException)
        {
            return null;
        }
        catch (JsonException)
        {
            return null;
        }
    }
}
