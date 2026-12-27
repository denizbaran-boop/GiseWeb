namespace Gise.Web.Services;

public record ApiSample(DateTime At, string Route, int Status, long Milliseconds);

// Bounded process-local diagnostics. Route templates exclude IDs, query strings and payment data.
public sealed class ApiMetrics
{
    private readonly Queue<ApiSample> samples = new();
    public void Add(ApiSample sample)
    {
        lock (samples)
        {
            if (samples.Count == 500) samples.Dequeue();
            samples.Enqueue(sample);
        }
    }

    public ApiSample[] Snapshot()
    {
        lock (samples) return samples.Reverse().ToArray();
    }
}
