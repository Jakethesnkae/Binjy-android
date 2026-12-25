package io.github.jakethesnkae.watchcloud;

import static org.junit.Assert.assertEquals;

import org.junit.Test;

public class AddressTest {
    @Test
    public void addresses() {
        String[][] cases = {
            {" 192.168.1.20:8000 ", "http://192.168.1.20:8000"}, {"nas:8000", "http://nas:8000"}, {"Nas.local/", "http://nas.local"}, {"[fd00::1]:8000", "http://[fd00::1]:8000"},
            {"watch.example.com", "https://watch.example.com"}, {"watch.example.com:8443/#/lib", "https://watch.example.com:8443"},
            {"HTTP://watch.example.com:80", "http://watch.example.com"}, {"https://a.b/#/room/X|Y", "https://a.b"}, {"https://a.b:443?x", "https://a.b"},
            {"", null}, {"my server", null}, {"ftp://a.b", null}, {"javascript://a.b", null}, {"https://", null},
            {"https://good.com@evil.com", null}, {"https://good.com\\.evil.com", null}, {null, null},
        };
        for (String[] c : cases) assertEquals(c[0], c[1], Address.of(c[0]));
    }
}
