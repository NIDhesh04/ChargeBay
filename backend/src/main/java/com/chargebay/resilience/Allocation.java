package com.chargebay.resilience;

import java.time.Instant;
import java.util.*;
import static java.util.Comparator.comparing;

public final class Allocation {
    private Allocation() {}

    public record Bay(UUID id, boolean dc, int socHundredths, Instant started, Instant paused,
                      int minimum, int maximum, int limit, Instant attempted, boolean reachable) {
        boolean ready(Instant now) {
            return reachable && (attempted==null || !attempted.plusSeconds(10).isAfter(now));
        }
    }
    public record Change(UUID sessionId, int watts) {}
    public record Plan(boolean controlled, Change change) {}

    private static final Comparator<Bay> ID = comparing(b -> b.id.toString());
    private static final Comparator<Bay> PAUSE = comparing(Bay::dc)
            .thenComparing(comparing(Bay::socHundredths).reversed())
            .thenComparing(comparing(Bay::started).reversed()).thenComparing(ID);
    private static final Comparator<Bay> RESUME = comparing(Bay::dc).reversed()
            .thenComparing(Bay::socHundredths).thenComparing(Bay::paused).thenComparing(ID);

    // One change per pass. Call again with freshly confirmed limits before allocating freed capacity.
    public static Plan next(List<Bay> bays, long sanctioned, long measured, boolean controlled, Instant now) {
        long budget = sanctioned*90/100;
        var running = new ArrayList<>(bays.stream().filter(b -> b.paused==null).sorted(ID).toList());
        var paused = bays.stream().filter(b -> b.paused!=null).sorted(RESUME).toList();
        long minimum = running.stream().mapToLong(Bay::minimum).sum();
        if (minimum>budget) {
            var candidate = running.stream().filter(Bay::reachable).min(PAUSE).filter(b -> b.ready(now));
            return new Plan(true,candidate.map(b -> new Change(b.id,0)).orElse(null));
        }
        controlled = !paused.isEmpty() || measured*100>=sanctioned*85 ||
                (controlled && measured*100>=sanctioned*75);
        Bay resume = paused.stream().filter(b -> b.ready(now) && !b.paused.plusSeconds(60).isAfter(now)
                && (budget-minimum)*100>=b.minimum*115L).findFirst().orElse(null);
        if (resume!=null) running.add(resume);
        running.sort(ID);
        var targets = distribute(running,controlled?budget:Long.MAX_VALUE);
        boolean reductionPending = false;
        for (var bay : running) {
            if (targets.get(bay.id)<bay.limit) {
                reductionPending = true;
                if (bay.ready(now)) return new Plan(controlled,new Change(bay.id,targets.get(bay.id)));
            }
        }
        if (reductionPending) return new Plan(controlled,null);
        if (resume!=null) return new Plan(true,new Change(resume.id,targets.get(resume.id)));
        for (var bay : running)
            if (bay.ready(now) && targets.get(bay.id)>bay.limit)
                return new Plan(controlled,new Change(bay.id,targets.get(bay.id)));
        return new Plan(controlled,null);
    }

    // Find the highest equal share that fits after clamping, then distribute residual watts lexically.
    private static Map<UUID,Integer> distribute(List<Bay> running,long budget) {
        int low=0, high=running.stream().mapToInt(Bay::maximum).max().orElse(0);
        while (low<high) {
            int share = high-(high-low)/2;
            long used = running.stream().mapToLong(b -> Math.clamp(share,b.minimum,b.maximum)).sum();
            if (used<=budget) low=share;
            else high=share-1;
        }
        var targets = new HashMap<UUID,Integer>();
        for (var b : running) {
            int watts = Math.clamp(low,b.minimum,b.maximum);
            targets.put(b.id,watts);
            budget -= watts;
        }
        for (var b : running)
            if (budget>0 && b.minimum<=low && low<b.maximum) {
                targets.put(b.id,low+1);
                budget--;
            }
        return targets;
    }
}
