// A pull request of a made-up library app, for the UP boards: OverdueLoan.cs's types have 20 uses in 6 files, two of
// them tests, and LibraryCalendar.cs's has one.

import type { FileDiff } from "@moonvane/core";
import { file, line } from "../../src/renderer/example/diff-lines.js";

const added = (path: string, text: string, from = 1): FileDiff => {
  const lines = text.trim().split("\n");
  return file(
    path,
    "added",
    lines.length,
    0,
    lines.map((l, i) => line("add", l, undefined, from + i)),
  );
};

export const overdueFiles: FileDiff[] = [
  added(
    "src/Loans/OverdueLoan.cs",
    `namespace Library.Loans;

/// <summary>A loan that should have come back, and why it hasn't.</summary>
public record OverdueLoan(Loan Loan, int DaysLate, OverdueReason Reason);

public enum OverdueReason { Forgotten, Renewed, Lost }

/// <summary>How late a loan may be before each reminder.</summary>
public class ReminderRules
{
    public int FirstAfterDays { get; init; } = 3;
    public int LastAfterDays { get; init; } = 30;
}

public interface IReminderSender
{
    Task Send(OverdueLoan loan, CancellationToken stop);
}

public record LateFee(decimal Amount);`,
  ),
  added(
    "src/Loans/LibraryCalendar.cs",
    `namespace Library.Loans;

/// <summary>The days the library is open, so a loan is never due on a closed one.</summary>
public class LibraryCalendar
{
    public bool IsOpen(DateOnly day) => day.DayOfWeek != DayOfWeek.Sunday;
}`,
  ),
  added(
    "src/Loans/OverdueFinder.cs",
    `namespace Library.Loans;

public class OverdueFinder(ILoanStore loans, LibraryCalendar days)
{
    public async IAsyncEnumerable<OverdueLoan> Find(DateOnly today)
    {
        await foreach (var loan in loans.Open())
        {
            if (loan.Due >= today || !days.IsOpen(today)) continue;
            yield return new OverdueLoan(loan, today.DayNumber - loan.Due.DayNumber, ReasonFor(loan));
        }
    }

    static OverdueReason ReasonFor(Loan loan) =>
        loan.ReportedLost ? OverdueReason.Lost
        : loan.Renewals > 0 ? OverdueReason.Renewed
        : OverdueReason.Forgotten;
}`,
  ),
  added(
    "src/Reminders/ReminderJob.cs",
    `namespace Library.Reminders;

public class ReminderJob(OverdueFinder finder, IReminderSender sender, ReminderRules rules)
{
    public async Task Run(DateOnly today, CancellationToken stop)
    {
        await foreach (OverdueLoan loan in finder.Find(today))
        {
            if (loan.Reason == OverdueReason.Lost) continue;
            if (IsDue(loan, rules)) await sender.Send(loan, stop);
        }
    }

    static bool IsDue(OverdueLoan loan, ReminderRules rules) =>
        loan.DaysLate == rules.FirstAfterDays || loan.DaysLate == rules.LastAfterDays;
}`,
  ),
  added(
    "src/Reminders/EmailReminder.cs",
    `namespace Library.Reminders;

public class EmailReminder(IMailer mail) : IReminderSender
{
    public Task Send(OverdueLoan loan, CancellationToken stop) =>
        mail.Send(loan.Loan.Borrower.Email, TextFor(loan), stop);

    static string TextFor(OverdueLoan loan) =>
        $"{loan.Loan.Book.Title} was due {loan.DaysLate} days ago.";
}`,
  ),
  added(
    "src/Program.cs",
    `builder.Services.AddSingleton<IReminderSender, EmailReminder>();
builder.Services.AddSingleton(new ReminderRules { FirstAfterDays = 2 });
builder.Services.AddHostedService<ReminderJob>();`,
    24,
  ),
  added(
    "tests/Loans/OverdueFinderTests.cs",
    `public class OverdueFinderTests
{
    [Fact]
    public async Task Finds_a_loan_a_day_late()
    {
        OverdueLoan found = await Only(finder.Find(Today));
        Assert.Equal(1, found.DaysLate);
        Assert.Equal(OverdueReason.Forgotten, found.Reason);
    }

    [Fact]
    public async Task Says_when_a_book_is_lost()
    {
        store.ReportLost(loan);
        Assert.Equal(OverdueReason.Lost, (await Only(finder.Find(Today))).Reason);
    }
}`,
  ),
  added(
    "tests/Reminders/EmailReminderTests.cs",
    `public class EmailReminderTests
{
    static OverdueLoan Late(int days) =>
        new OverdueLoan(ALoan(), days, OverdueReason.Forgotten);

    [Fact]
    public async Task Says_how_late_the_book_is()
    {
        await reminder.Send(Late(3), default);
        Assert.Contains("3 days ago", mail.Last.Text);
    }
}`,
  ),
];
