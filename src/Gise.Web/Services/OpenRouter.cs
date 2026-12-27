using System.Net.Http.Headers;
using System.Text.Json;

namespace Gise.Web.Services;

internal static class OpenRouter
{
    // Keep Turkish words readable inside the JSON text given to the model.
    private static readonly JsonSerializerOptions PromptOptions = new()
    {
        Encoder = System.Text.Encodings.Web.JavaScriptEncoder.Create(System.Text.Unicode.UnicodeRanges.All)
    };
    public static string Data(object value) => JsonSerializer.Serialize(value, PromptOptions);

    private const string Primary = "nvidia/nemotron-3.5-lightning:free";

    public static async Task<string> JsonAsync(IHttpClientFactory clients, string key, object messages,
        int maxTokens, double temperature, CancellationToken ct)
    {
        key = key.Trim();
        if (key.Length == 0 || key.Any(c => c < 33 || c > 126)) throw new FormatException("Invalid API key format.");
        using var request = new HttpRequestMessage(HttpMethod.Post, "https://openrouter.ai/api/v1/chat/completions");
        request.Headers.Authorization = new AuthenticationHeaderValue("Bearer", key);
        request.Content = JsonContent.Create(new
        {
            models = new[] { Primary, "openrouter/free" }, messages, max_tokens = maxTokens, temperature,
            response_format = new { type = "json_object" },
            reasoning = new { enabled = false }
        });
        using var client = clients.CreateClient("OpenRouter");
        using var response = await client.SendAsync(request, ct);
        response.EnsureSuccessStatusCode();
        using var data = await response.Content.ReadFromJsonAsync<JsonDocument>(ct);
        if (data is null || !data.RootElement.TryGetProperty("choices", out var choices) || choices.GetArrayLength() == 0 ||
            !choices[0].TryGetProperty("message", out var message) || !message.TryGetProperty("content", out var content) ||
            content.GetString() is not string raw) throw new JsonException("No model response.");
        // Some providers wrap the JSON in a Markdown code block.
        var start = raw.IndexOf('{');
        var end = raw.LastIndexOf('}');
        if (start < 0 || end <= start) throw new JsonException("Missing JSON object.");
        return raw[start..(end + 1)];
    }
}
