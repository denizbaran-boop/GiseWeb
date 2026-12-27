using Gise.Web.Models;
using Microsoft.EntityFrameworkCore;

namespace Gise.Web.Data;

public class GiseDbContext(DbContextOptions<GiseDbContext> options) : DbContext(options)
{
    public DbSet<PlatformSettings> Settings => Set<PlatformSettings>();

    // Serialize changes to the same event, leaving unrelated sales independent on PostgreSQL.
    public async Task LockEventAsync(int id, CancellationToken ct)
    {
        if (Database.IsNpgsql())
            await Database.ExecuteSqlInterpolatedAsync($"SELECT id FROM events WHERE id = {id} FOR UPDATE", ct);
    }

    public DbSet<User> Users => Set<User>();
    public DbSet<Event> Events => Set<Event>();
    public DbSet<TicketTier> TicketTiers => Set<TicketTier>();
    public DbSet<Order> Orders => Set<Order>();
    public DbSet<OrderItem> OrderItems => Set<OrderItem>();
    public DbSet<Ticket> Tickets => Set<Ticket>();
    public DbSet<AuditLog> AuditLogs => Set<AuditLog>();

    protected override void OnModelCreating(ModelBuilder b)
    {
        b.Entity<User>(e =>
        {
            if (!Database.IsNpgsql()) e.Property(u => u.Username).UseCollation("NOCASE");
            if (!Database.IsNpgsql()) e.Property(u => u.Email).UseCollation("NOCASE");
            e.HasIndex(u => u.Username).IsUnique();
            e.HasIndex(u => u.Email).IsUnique();
        });

        b.Entity<Event>(e =>
        {
            e.HasOne(x => x.Organizer).WithMany(u => u.Events).HasForeignKey(x => x.OrganizerId).OnDelete(DeleteBehavior.Restrict);
            e.HasIndex(x => new { x.Status, x.StartsAt });
            e.HasIndex(x => x.Category);
            e.Property(x => x.RefundWindowHours).HasDefaultValue(Event.DefaultRefundWindowHours).HasSentinel(-1);
        });

        b.Entity<TicketTier>(e =>
        {
            e.HasOne(t => t.Event).WithMany(x => x.Tiers).HasForeignKey(t => t.EventId).OnDelete(DeleteBehavior.Cascade);
            e.ToTable(t => t.HasCheckConstraint("CK_Tier_Sold", "Sold >= 0 AND Sold <= Capacity"));
        });

        b.Entity<Order>(e =>
        {
            e.HasIndex(o => o.Code).IsUnique();
            e.HasIndex(o => new { o.Status, o.ExpiresAt });
            e.HasOne(o => o.User).WithMany(u => u.Orders).HasForeignKey(o => o.UserId).OnDelete(DeleteBehavior.Restrict);
            e.HasOne(o => o.Event).WithMany().HasForeignKey(o => o.EventId).OnDelete(DeleteBehavior.Restrict);
        });

        b.Entity<OrderItem>(e =>
        {
            e.HasOne(i => i.Order).WithMany(o => o.Items).HasForeignKey(i => i.OrderId).OnDelete(DeleteBehavior.Cascade);
            e.HasOne(i => i.Tier).WithMany().HasForeignKey(i => i.TierId).OnDelete(DeleteBehavior.Restrict);
        });

        b.Entity<Ticket>(e =>
        {
            e.HasIndex(t => t.Code).IsUnique();
            e.HasOne(t => t.Order).WithMany(o => o.Tickets).HasForeignKey(t => t.OrderId).OnDelete(DeleteBehavior.Cascade);
            e.HasOne(t => t.Tier).WithMany().HasForeignKey(t => t.TierId).OnDelete(DeleteBehavior.Restrict);
        });

        b.Entity<AuditLog>().HasIndex(a => a.CreatedAt);
        if (Database.IsNpgsql())
        {
            // Match the unquoted identifiers used in the conditional stock updates.
            foreach (var entity in b.Model.GetEntityTypes())
            {
                entity.SetTableName(entity.GetTableName()!.ToLowerInvariant());
                foreach (var property in entity.GetProperties())
                {
                    property.SetColumnName(property.Name.ToLowerInvariant());
                    if ((Nullable.GetUnderlyingType(property.ClrType) ?? property.ClrType) == typeof(DateTime))
                        property.SetColumnType("timestamp without time zone");
                }
            }
        }
    }
}
