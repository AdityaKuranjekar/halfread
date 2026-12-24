def wrong_arguments(text):
    return text


def always_an_error(text, request):
    raise OSError("no such file")
