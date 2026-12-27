using Gise.Web.Services;
using Microsoft.AspNetCore.Mvc;
using Microsoft.AspNetCore.RateLimiting;

namespace Gise.Web.Controllers.Api;

[ApiController, Route("api/assistant")]
public class AssistantController(AssistantService assistant, EventQueryService events) : ControllerBase
{
    [HttpPost, EnableRateLimiting("assistant"), RequestSizeLimit(32768)]
    public async Task<IActionResult> Ask(AssistantRequest input, CancellationToken ct)
    {
        if (input.History is null || input.LastIds is null || input.History.Any(t => t is null || t.Role is not ("user" or "assistant")))
            return BadRequest();
        var catalog = assistant.Enabled ? await events.SearchAsync(new(), ct) : [];
        var plan = await assistant.AskAsync(input, catalog, ct);
        return Ok(new { plan, source = plan is null ? "local" : plan.Language is null ? "blocked" : "openrouter" });
    }
}
