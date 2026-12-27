using Gise.Web.Infrastructure;
using Gise.Web.Models;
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
        var catalog = assistant.Enabled || AssistantService.LocalPlan(input.Message)?.Intent == "personal"
            ? await events.SearchAsync(new(), ct) : [];
        var plan = await assistant.AskAsync(input, catalog, ct);
        if (plan?.Intent == "personal")
        {
            var discovery = User.IsInRole(Roles.Attendee)
                ? await events.DiscoverAsync(User.Id(), catalog, ct)
                : new Discovery([], catalog.Where(e => EventQueryService.Left(e) > 0).Take(3).ToList(), []);
            var matched = discovery.Matches.Count > 0;
            var ids = (matched ? discovery.Matches : discovery.Alternatives).Take(3).Select(e => e.Id).ToArray();
            plan = new AssistantPlan(matched ? "personal" : "explore", ids, plan.Language, Reasons: discovery.Reasons);
            return Ok(new { plan, source = "local" });
        }
        return Ok(new { plan, source = plan is null ? "local" : plan.Language is null ? "blocked" : "openrouter" });
    }
}
