using System.Text.Json;
using HiileikeHome.Lore;
using HiileikeHome.Planner;
using Microsoft.AspNetCore.Antiforgery;
using Microsoft.AspNetCore.Mvc;

namespace HiileikeHome.StoryBuilder;

public static class StoryBuilderEndpoints
{
    private const int MaxBytes = 12_000_000;
    private static readonly SemaphoreSlim SaveLock = new(1, 1);
    private static readonly JsonSerializerOptions Json = new(JsonSerializerDefaults.Web);
    private sealed record Workspace(Guid Version, JsonElement Project);

    private static bool HasArray(JsonElement value, string name) =>
        value.TryGetProperty(name, out var field) && field.ValueKind == JsonValueKind.Array;

    private static bool TryReadObject(string path, out JsonElement data)
    {
        data = default;
        try
        {
            if (!File.Exists(path) || new FileInfo(path).Length > MaxBytes)
                return false;
            using var stream = File.OpenRead(path);
            data = JsonSerializer.Deserialize<JsonElement>(stream);
            return data.ValueKind == JsonValueKind.Object;
        }
        catch (Exception error) when (error is IOException or UnauthorizedAccessException or JsonException)
        {
            return false;
        }
    }

    public static void MapStoryBuilder(this WebApplication app)
    {
        var pages = app.MapGroup("/story-builder").RequireAuthorization();
        pages.AddEndpointFilter(async (context, next) =>
        {
            var headers = context.HttpContext.Response.Headers;
            headers.CacheControl = "private, no-store";
            headers.XContentTypeOptions = "nosniff";
            headers.ContentSecurityPolicy = "default-src 'none'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src data: 'self'; connect-src 'self'; base-uri 'none'; frame-ancestors 'none'";
            return await next(context);
        });

        void Asset(string route, string file, string type)
        {
            string path = Path.Combine(app.Environment.ContentRootPath, "StoryBuilder", "Web", file);
            pages.MapGet(route, () => Results.File(path, type));
        }

        Asset("", "index.html", "text/html; charset=utf-8");
        Asset("/builder.css", "builder.css", "text/css; charset=utf-8");
        Asset("/builder.js", "builder.js", "text/javascript; charset=utf-8");
        Asset("/author.css", "author.css", "text/css; charset=utf-8");
        Asset("/author.js", "author.js", "text/javascript; charset=utf-8");
        Asset("/studio.js", "studio.js", "text/javascript; charset=utf-8");
        pages.MapGet("/source.js", () =>
        {
            var configured = app.Configuration["StoryBuilder:UnityProjectPath"];
            string root = string.IsNullOrWhiteSpace(configured)
                ? Path.GetFullPath(Path.Combine(app.Environment.ContentRootPath, "..", "DemonsArcade"))
                : Path.GetFullPath(configured);
            string cache = Path.Combine(root, "Library", "StoryAtlas");
            string? graphPath = app.Configuration["StoryBuilder:UnityStoryPath"];
            if (string.IsNullOrWhiteSpace(graphPath))
            {
                if (TryReadObject(Path.Combine(cache, "Active.json"), out var active) &&
                    active.TryGetProperty("file", out var file) && file.ValueKind == JsonValueKind.String &&
                    file.GetString() is string name && name.EndsWith(".json", StringComparison.OrdinalIgnoreCase) &&
                    name.IndexOfAny(Path.GetInvalidFileNameChars()) < 0 && !name.Contains('\\') && !name.Contains('/'))
                    graphPath = Path.Combine(root, "Assets", "_Game", "Stories", name);
            }

            bool graphLive = TryReadObject(graphPath ?? "", out var graph) &&
                graph.TryGetProperty("format", out var format) && format.ValueKind == JsonValueKind.String && format.ValueEquals("story-graph/1") &&
                HasArray(graph, "nodes") && HasArray(graph, "edges");
            bool catalogLive = TryReadObject(Path.Combine(cache, "Catalog.json"), out var index) && HasArray(index, "items");
            var payload = new
            {
                graph = graphLive ? (JsonElement?)graph : null,
                graphLive,
                catalog = catalogLive ? index.GetProperty("items").EnumerateArray()
                    .Where(item => item.ValueKind == JsonValueKind.Object &&
                        item.TryGetProperty("path", out var path) && path.ValueKind == JsonValueKind.String &&
                        path.GetString()!.StartsWith("Assets/_Game/", StringComparison.Ordinal)).ToArray() : [],
                catalogLive
            };
            return Results.Text("const unityStory = " + JsonSerializer.Serialize(payload) + ";", "text/javascript");
        });
        pages.MapGet("/notes", Notes);

        var directory = Path.Combine(LoreStore.DataRoot(app.Environment, app.Configuration), "story-builder");
        pages.MapGet("/draft", async (HttpContext context, IAntiforgery csrf) =>
        {
            var owner = PlannerStore.TryGetOwnerKey(context.User);
            if (owner == null)
                return Results.Forbid();

            var token = csrf.GetAndStoreTokens(context).RequestToken;
            var draft = await ReadAsync(Path.Combine(directory, owner + ".json"), context.RequestAborted);
            return Results.Json(new { token, version = draft?.Version, project = draft?.Project });
        });

        pages.MapPut("/draft", async (HttpContext context, IAntiforgery csrf) =>
        {
            var owner = PlannerStore.TryGetOwnerKey(context.User);
            if (owner == null)
                return Results.Forbid();
            if (!await csrf.IsRequestValidAsync(context))
                return Results.BadRequest();
            if (!context.Request.HasJsonContentType() || context.Request.ContentLength is not (> 0 and <= MaxBytes))
                return Results.BadRequest();

            var ct = context.RequestAborted;
            JsonElement data;
            try
            {
                data = await context.Request.ReadFromJsonAsync<JsonElement>(ct);
            }
            catch (JsonException)
            {
                return Results.BadRequest();
            }

            if (data.ValueKind != JsonValueKind.Object || !data.TryGetProperty("draft", out var draft)
                || draft.ValueKind != JsonValueKind.Object || !data.TryGetProperty("revs", out var revisions)
                || revisions.ValueKind != JsonValueKind.Array || revisions.GetArrayLength() == 0
                || !data.TryGetProperty("parent", out var parent) || parent.ValueKind != JsonValueKind.String)
                return Results.BadRequest();

            Directory.CreateDirectory(directory);
            string path = Path.Combine(directory, owner + ".json");
            var next = new Workspace(Guid.NewGuid(), data);
            string temporary = path + "." + next.Version + ".tmp";
            await SaveLock.WaitAsync(ct);
            try
            {
                var current = await ReadAsync(path, ct);
                if (context.Request.Headers["X-Story-Version"].ToString() != (current?.Version.ToString() ?? "new"))
                    return Results.Conflict();

                await File.WriteAllTextAsync(temporary, JsonSerializer.Serialize(next, Json), ct);
                File.Move(temporary, path, true);
                return Results.Json(new { version = next.Version });
            }
            finally
            {
                SaveLock.Release();
                File.Delete(temporary);
            }
        }).WithMetadata(new RequestSizeLimitAttribute(MaxBytes));
    }

    private static async Task<Workspace?> ReadAsync(string path, CancellationToken ct)
    {
        if (!File.Exists(path))
            return null;
        await using var source = new FileStream(path, FileMode.Open, FileAccess.Read, FileShare.Read | FileShare.Delete);
        return await JsonSerializer.DeserializeAsync<Workspace>(source, Json, ct);
    }

    private static async Task<IResult> Notes(HttpContext context, PlannerStore planner, LoreStore store)
    {
        if (PlannerStore.TryGetOwnerKey(context.User) == null)
            return Results.Forbid();

        var workspace = await planner.ReadAsync(context.User);
        var scope = ProjectNotesWorkspace.Access(workspace);
        var entries = store.Snapshot(null, scope).Entries;
        var visible = entries.Select(entry => entry.Id).ToHashSet();
        return Results.Json(entries.Select(entry => new
        {
            entry.Id, entry.Title, entry.Summary, entry.Notes, entry.Implementation,
            entry.Kind, entry.CategoryLabel, entry.Revision,
            Project = scope.ProjectFor(entry),
            Links = entry.Links.Where(visible.Contains)
        }));
    }
}
