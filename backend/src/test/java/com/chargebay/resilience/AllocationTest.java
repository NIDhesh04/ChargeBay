package com.chargebay.resilience;

import java.util.*;
import java.time.Instant;
import org.junit.jupiter.api.Test;
import static com.chargebay.resilience.Allocation.*;
import static org.assertj.core.api.Assertions.*;

class AllocationTest {
    final Instant now = Instant.parse("2026-12-05T06:00:00Z");
    Bay bay(int id, boolean dc,int soc,int age) {
        return new Bay(new UUID(0,id),dc,soc*100,now.minusSeconds(age),null,dc?10000:4140,60000,60000,null,true);
    }

    @Test void sheddingOrderAndExactFit() {
        var bays = new ArrayList<>(List.of(bay(1,true,99,1),bay(2,false,0,1),
                bay(3,false,90,5),bay(5,false,90,2),bay(4,false,90,2)));
        for (int id : List.of(4,5,3,2,1)) {
            var change = next(bays,1000,0,false,now).change();
            assertThat(change).isEqualTo(new Change(new UUID(0,id),0));
            bays.removeIf(b -> b.id().equals(change.sessionId()));
        }
        assertThat(next(List.of(bay(1,false,0,1)),4600,4000,false,now).change().watts()).isEqualTo(4140);
    }

    @Test void hysteresisCooldownAndHardwareClamp() {
        var bay = new Bay(new UUID(0,1),true,10,now,null,10000,60000,60000,now.minusSeconds(9),true);
        assertThat(next(List.of(bay),50000,42499,false,now).controlled()).isFalse();
        assertThat(next(List.of(bay),50000,42500,false,now)).isEqualTo(new Plan(true,null));
        assertThat(next(List.of(bay),50000,42500,false,now.plusSeconds(1)).change().watts()).isEqualTo(45000);
        assertThat(next(List.of(bay),50000,37500,true,now).controlled()).isTrue();
        assertThat(next(List.of(bay),50000,37499,true,now).controlled()).isFalse();
        var both = List.of(bay(1,true,0,1),bay(2,false,0,1));
        assertThat(next(both,16000,14000,false,now).change().watts()).isEqualTo(10000);
    }

    Bay paused(int id,boolean dc,int soc,int wait) {
        return new Bay(new UUID(0,id),dc,soc,now.minusSeconds(500),now.minusSeconds(wait),10000,60000,0,null,true);
    }

    @Test void holdHeadroomAndResumeOrder() {
        var bays = List.of(paused(1,true,0,59));
        assertThat(next(bays,12778,0,true,now).change()).isNull();
        assertThat(next(bays,12777,0,true,now.plusSeconds(1)).change()).isNull();
        assertThat(next(bays,12778,0,true,now.plusSeconds(1)).change().watts()).isEqualTo(11500);
        var queue = List.of(paused(1,false,0,90),paused(2,true,55,90),
                paused(3,true,10,65),paused(5,true,10,80),paused(4,true,10,80));
        assertThat(next(queue,50000,0,true,now).change().sessionId()).isEqualTo(new UUID(0,4));
    }
}
