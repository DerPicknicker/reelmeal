"""One Picnic operation per invocation. Credentials travel through stdin."""
import json
import sys
import traceback
from datetime import datetime, timezone
from email.utils import parsedate_to_datetime

from python_picnic_api2 import PicnicAPI
from python_picnic_api2.session import Picnic2FAError, Picnic2FARequired, PicnicAuthError


def cart_contents(cart):
    if cart.id != "shopping_cart":
        raise ValueError("Unexpected cart")
    counts = {}
    unavailable = set()
    available_count = 0
    for line in cart.items:
        for article in line.items:
            if not article.id:
                raise ValueError("Missing product ID")
            quantity = next((d.quantity for d in article.decorators if d.type == "QUANTITY"), None)
            if quantity is None:
                quantity = (article.raw or {}).get("quantity", 1)
            if not isinstance(quantity, int) or quantity < 1:
                raise ValueError("Invalid cart quantity")
            counts[article.id] = counts.get(article.id, 0) + quantity
            # Picnic excludes unavailable packs from the cart total, but their
            # quantities still matter when reconciling individual products.
            if any(d.type == "UNAVAILABLE" for d in article.decorators):
                unavailable.add(article.id)
            else:
                available_count += quantity
    if cart.total_count is not None and cart.total_count != available_count:
        raise ValueError("Unrecognised cart quantities")
    return {"counts": counts, "unavailable": sorted(unavailable)}


# Only report structured metadata. Exception messages, URLs, response bodies and
# headers can contain account details or authentication tokens.
def observe_http(response, observed):
    status = getattr(response, "status_code", None)
    if not isinstance(status, int):
        return
    observed["httpStatus"] = status
    retry = getattr(response, "headers", {}).get("Retry-After", "")
    if retry:
        try:
            seconds = int(retry) if retry.isdigit() else int(
                (parsedate_to_datetime(retry) - datetime.now(timezone.utc)).total_seconds()) + 1
            observed["retryAfterSeconds"] = max(0, seconds)
        except (ValueError, TypeError, OverflowError):
            pass


def diagnostic(error, observed):
    observe_http(getattr(error, "response", None), observed)
    frames = traceback.extract_tb(error.__traceback__)
    detail = {**observed, "exception": type(error).__name__,
              "location": " > ".join(f"{frame.filename.rsplit('/', 1)[-1]}:{frame.lineno}:{frame.name}"
                                     for frame in frames[-4:])}
    # These messages are defined in this bridge, not supplied by Picnic.
    if isinstance(error, ValueError) and str(error) in (
        "Unexpected cart", "Missing product ID", "Invalid cart quantity", "Unrecognised cart quantities"
    ):
        detail["reason"] = str(error)
    return detail


def run(request, observed):
    client = PicnicAPI(country_code=request["country"], auth_token=request.get("token"),
                       device_id=request.get("device"))
    # Requests response hooks run before a session wrapper can raise an API error.
    if hasattr(client.session, "hooks"):
        def capture_response(response, *args, **kwargs):
            observe_http(response, observed)
        client.session.hooks.setdefault("response", []).append(capture_response)
    original_request = client.session.request

    def tracked_request(*args, **kwargs):
        kwargs.setdefault("timeout", (5, 12))
        observed.clear()
        response = original_request(*args, **kwargs)
        observe_http(response, observed)
        return response

    client.session.request = tracked_request
    action = request["action"]

    if action == "login":
        try:
            client.login(request["email"], request["password"])
        except Picnic2FARequired:
            client.generate_2fa_code(request["channel"])
            return {"challenge": True, "token": client.session.auth_token, "device": client.device_id}
    if action == "resend":
        client.generate_2fa_code(request["channel"])
        return {"challenge": True, "token": client.session.auth_token, "device": client.device_id}
    if action == "verify":
        client.verify_2fa_code(request["code"])
    if action in ("login", "verify"):
        user = client.get_user()
        if not client.session.auth_token or not user.user_id:
            raise PicnicAuthError("Missing account")
        return {"account": user.user_id, "token": client.session.auth_token, "device": client.device_id}

    if action == "search":
        result = client.search(request["query"])
        products = [{"id": item.id, "name": item.name, "size": item.unit_quantity,
                     "sizeHint": item.unit_quantity_sub, "maxCount": item.max_count,
                     "available": not any(isinstance(d, dict) and d.get("type") == "UNAVAILABLE"
                                          for d in item.decorators),
                     "price": item.display_price} for item in result.items if item.id and item.name]
        return {"products": products[:30], "token": client.session.auth_token}

    if action == "add":
        cart = client.add_product(request["id"], request["count"])
    elif action == "remove":
        cart = client.remove_product(request["id"], request["count"])
    else:
        cart = client.get_cart()
    return {**cart_contents(cart), "token": client.session.auth_token}


def main():
    request = json.load(sys.stdin)
    observed = {}
    try:
        result = run(request, observed)
    except Exception as error:
        detail = diagnostic(error, observed)
        if detail.get("httpStatus") == 429:
            code = "rateLimited"
        elif isinstance(error, Picnic2FAError):
            code = "invalidCode" if request["action"] == "verify" else "remote"
        elif isinstance(error, PicnicAuthError) or detail.get("httpStatus") == 401:
            code = "auth"
        else:
            code = "remote"
        result = {"error": code, "diagnostic": detail}
    print(json.dumps(result))


if __name__ == "__main__":
    main()
