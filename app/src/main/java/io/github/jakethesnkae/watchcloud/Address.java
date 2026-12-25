package io.github.jakethesnkae.watchcloud;

import java.net.URI;
import java.net.URISyntaxException;
import java.util.Locale;
import java.util.regex.Matcher;
import java.util.regex.Pattern;

final class Address {
    private static final Pattern START = Pattern.compile("^(?:([a-zA-Z]+)://)?([^/?#]+)");
    private static final Pattern AT_HOME = Pattern.compile("(\\d+\\.){3}\\d+|\\[.*]|[^.]+|.*\\.(local|lan|home|internal)", Pattern.CASE_INSENSITIVE);

    /**
     * The server part of a link or of what someone typed, such as https://watch.example.com, or null.
     * Without http or https in front, names on the internet get https, so a password never goes out readable by accident.
     */
    static String of(String text) {
        Matcher m = START.matcher(text == null ? "" : text.trim());
        if (!m.find()) return null;
        try {
            String scheme = m.group(1);
            if (scheme == null && text.contains("://")) return null;
            if (scheme == null) scheme = AT_HOME.matcher(m.group(2).replaceFirst(":\\d*$", "")).matches() ? "http" : "https";
            scheme = scheme.toLowerCase(Locale.ROOT);
            URI u = new URI(scheme + "://" + m.group(2));
            if (!scheme.matches("https?") || u.getHost() == null || u.getUserInfo() != null || u.getPort() > 65535) return null;
            boolean usual = u.getPort() < 0 || u.getPort() == (scheme.equals("https") ? 443 : 80);
            return scheme + "://" + u.getHost().toLowerCase(Locale.ROOT) + (usual ? "" : ":" + u.getPort());
        } catch (URISyntaxException e) {
            return null;
        }
    }

    private Address() {}
}
